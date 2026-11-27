import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { attachments } from "@evaluna/db/schema";
import { eq, lt } from "drizzle-orm";
import { isExternalDriver, storeMedia } from "@/lib/storage/object-storage";

/**
 * Attendance image storage — mirrors the hardened Finance upload pattern:
 * private, gitignored root (never /public), MIME whitelist that also derives
 * the on-disk extension (no client filename trust), random stored name, size
 * cap. Each check-in / check-out image is a SEPARATE attachment row and is
 * never overwritten.
 *
 * Retention is configurable via ATTENDANCE_IMAGE_RETENTION_DAYS (default 30).
 * `purgeExpiredImages` deletes the image *file* after retention but KEEPS the
 * attachment metadata row for the audit trail (storage_path is cleared).
 */

// biome-ignore lint/suspicious/noExplicitAny: drizzle db/tx handle
type DB = any;

export const ATTENDANCE_MAX_BYTES = 8 * 1024 * 1024; // 8 MB
export const ATTENDANCE_ALLOWED_MIME: Record<string, string> = {
	"image/jpeg": ".jpg",
	"image/png": ".png",
	"image/webp": ".webp",
};
export const ATTENDANCE_ENTITY = {
	checkIn: "attendance_checkin",
	checkOut: "attendance_checkout",
} as const;

export function attendanceUploadRoot(): string {
	if (process.env.ATTENDANCE_UPLOAD_DIR) {
		return process.env.ATTENDANCE_UPLOAD_DIR;
	}
	if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
		return path.join("/tmp", "uploads", "attendance");
	}
	if (existsSync(path.join(process.cwd(), "apps", "web"))) {
		return path.join(process.cwd(), "apps", "web", "uploads", "attendance");
	}
	return path.join(process.cwd(), "uploads", "attendance");
}

export function retentionDays(): number {
	const n = Number(process.env.ATTENDANCE_IMAGE_RETENTION_DAYS ?? "30");
	return Number.isFinite(n) && n > 0 ? n : 30;
}

/**
 * Persist a live-captured attendance image to disk + attachments. Returns the
 * new attachment id and relative path. Throws on bad MIME / size.
 */
export async function storeAttendanceImage(
	db: DB,
	params: {
		buffer: Buffer;
		mime: string;
		originalName: string;
		branchId: number | null;
		entityType: string;
		uploadedBy: string;
	},
): Promise<{ id: number; storagePath: string }> {
	const ext = ATTENDANCE_ALLOWED_MIME[params.mime];
	if (!ext) {
		throw new Error("Unsupported image type. Allowed: JPG, PNG, WEBP.");
	}
	if (
		params.buffer.length <= 0 ||
		params.buffer.length > ATTENDANCE_MAX_BYTES
	) {
		throw new Error("Image must be between 1 byte and 8 MB.");
	}

	const branchSeg = params.branchId != null ? `b${params.branchId}` : "shared";
	const storedName = `${randomUUID()}${ext}`;
	const relDir = path.join(branchSeg, params.entityType);
	const relPath = path.join(relDir, storedName).split(path.sep).join("/");

	// Priority 1: External Object Storage (Cloudinary / S3 / R2)
	let storagePath = relPath;
	let fileSize = params.buffer.length;
	let externalStored = false;
	try {
		const mediaRes = await storeMedia({
			folder: `attendance/${branchSeg}`,
			fileName: storedName,
			buffer: params.buffer,
			mimeType: params.mime,
			localRoot: path.join(attendanceUploadRoot(), relDir),
			preset: "avatar",
		});
		if (isExternalDriver(mediaRes.driver)) {
			storagePath = mediaRes.publicUrl;
			fileSize = mediaRes.size;
			externalStored = true;
		}
	} catch (extErr) {
		console.warn("[attendance-storage] External storage failed, trying local fallback:", extErr);
	}

	// Priority 2: Best-effort local file write (when external storage is not configured)
	let diskWritten = externalStored;
	if (!externalStored) {
		try {
			const absDir = path.join(attendanceUploadRoot(), relDir);
			await mkdir(absDir, { recursive: true });
			await writeFile(path.join(absDir, storedName), params.buffer);
			diskWritten = true;
		} catch (diskErr) {
			console.warn("[attendance-storage] Ephemeral/read-only disk write skipped (using DB persistence):", diskErr);
		}
	}

	// Avoid PostgreSQL Base64 Bloat:
	// Only store base64 in DB if external storage wasn't used AND (serverless or disk write failed)
	const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
	const b64Data = !externalStored && (isServerless || !diskWritten)
		? params.buffer.toString("base64")
		: null;

	const [row] = await db
		.insert(attachments)
		.values({
			branch_id: params.branchId ?? null,
			entity_type: params.entityType,
			entity_id: null,
			file_name: params.originalName.slice(0, 255),
			stored_name: storedName,
			mime_type: params.mime,
			file_size: fileSize,
			storage_path: storagePath,
			file_data: b64Data,
			uploaded_by: params.uploadedBy,
		})
		.returning();
	return { id: row.id, storagePath };
}

/**
 * Delete attendance image FILES older than the retention window while keeping
 * their attachment metadata rows (audit trail). The row is marked
 * `is_deleted=true` with `deleted_at` set; storage_path is retained for
 * forensic reference but the on-disk file is removed. Idempotent; safe to run
 * on a schedule. Returns the count of files purged.
 */
export async function purgeExpiredImages(db: DB): Promise<number> {
	const cutoff = new Date();
	cutoff.setDate(cutoff.getDate() - retentionDays());

	const rows = await db
		.select({
			id: attachments.id,
			storagePath: attachments.storage_path,
			entityType: attachments.entity_type,
			isDeleted: attachments.is_deleted,
		})
		.from(attachments)
		.where(lt(attachments.created_at, cutoff));

	let purged = 0;
	for (const r of rows) {
		if (
			r.isDeleted === true ||
			r.storagePath == null ||
			!String(r.entityType ?? "").startsWith("attendance_")
		) {
			continue;
		}
		try {
			await unlink(path.join(attendanceUploadRoot(), r.storagePath));
		} catch {
			// file may already be gone; still mark metadata below
		}
		await db
			.update(attachments)
			.set({ is_deleted: true, deleted_at: new Date() })
			.where(eq(attachments.id, r.id));
		purged++;
	}
	return purged;
}
