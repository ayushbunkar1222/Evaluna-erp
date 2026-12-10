import { createHash, createHmac } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

export type StorageDriver = "cloudinary" | "s3_r2" | "local_disk";
export type MediaPreset = "avatar" | "product" | "document" | "video" | "default";

export interface StorageUploadResult {
	storagePath: string;
	publicUrl: string;
	size: number;
	mimeType: string;
	driver: StorageDriver;
	publicId?: string;
}

export interface StorageConfig {
	bucketName?: string;
	endpoint?: string;
	accessKeyId?: string;
	secretAccessKey?: string;
	region?: string;
	publicBaseUrl?: string;
}

export interface CloudinaryConfig {
	cloudName: string;
	apiKey: string;
	apiSecret: string;
	baseFolder: string;
}

export interface StoreMediaOptions {
	folder: string;
	fileName: string;
	buffer: Buffer;
	mimeType: string;
	localRoot?: string;
	preset?: MediaPreset;
}

export function isRemoteUrl(value: string | null | undefined): boolean {
	return Boolean(value && /^https?:\/\//i.test(value.trim()));
}

export function isExternalDriver(driver: StorageDriver | undefined): boolean {
	return driver === "cloudinary" || driver === "s3_r2";
}

function getCloudinaryConfig(): CloudinaryConfig | null {
	const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
	const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
	const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
	const baseFolder = (process.env.CLOUDINARY_BASE_FOLDER || "evaluna")
		.trim()
		.replace(/^\/+|\/+$/g, "");

	if (cloudName && apiKey && apiSecret) {
		return { cloudName, apiKey, apiSecret, baseFolder };
	}
	return null;
}

function getS3Config(): StorageConfig | null {
	const bucket =
		process.env.R2_BUCKET_NAME ||
		process.env.S3_BUCKET_NAME ||
		process.env.S3_BUCKET;
	const endpoint = process.env.R2_ENDPOINT || process.env.S3_ENDPOINT;
	const accessKeyId =
		process.env.R2_ACCESS_KEY_ID ||
		process.env.S3_ACCESS_KEY_ID ||
		process.env.AWS_ACCESS_KEY_ID;
	const secretAccessKey =
		process.env.R2_SECRET_ACCESS_KEY ||
		process.env.S3_SECRET_ACCESS_KEY ||
		process.env.AWS_SECRET_ACCESS_KEY;
	const publicBaseUrl =
		process.env.R2_PUBLIC_URL ||
		process.env.S3_PUBLIC_URL ||
		process.env.NEXT_PUBLIC_CDN_URL;

	if (bucket && accessKeyId && secretAccessKey) {
		return {
			bucketName: bucket,
			endpoint: endpoint || `https://${bucket}.s3.amazonaws.com`,
			accessKeyId,
			secretAccessKey,
			region: process.env.AWS_REGION || "auto",
			publicBaseUrl: publicBaseUrl?.replace(/\/$/, ""),
		};
	}
	return null;
}

function getCloudinaryTransformation(
	mimeType: string,
	preset: MediaPreset,
): { resourceType: "image" | "video" | "raw" | "auto"; transformation?: string } {
	const mime = mimeType.toLowerCase();

	if (mime.startsWith("video/") || preset === "video") {
		return {
			resourceType: "video",
			transformation: "q_auto:good,vc_auto",
		};
	}

	if (mime === "image/svg+xml" || mime === "application/pdf" || !mime.startsWith("image/")) {
		return { resourceType: "auto" };
	}

	switch (preset) {
		case "avatar":
			return {
				resourceType: "image",
				transformation: "c_limit,w_512,h_512,q_auto:good,f_auto",
			};
		case "document":
			return {
				resourceType: "image",
				transformation: "c_limit,w_2000,h_2000,q_auto:good,f_auto",
			};
		case "product":
		default:
			return {
				resourceType: "image",
				transformation: "c_limit,w_1600,h_1600,q_auto:good,f_auto",
			};
	}
}

/**
 * Uploads any image, video, or document to Cloudinary with incoming
 * optimization (best quality, minimal storage) using signed REST API.
 */
async function uploadToCloudinary(
	folder: string,
	fileName: string,
	buffer: Buffer,
	mimeType: string,
	preset: MediaPreset,
	cfg: CloudinaryConfig,
): Promise<StorageUploadResult> {
	const timestamp = Math.floor(Date.now() / 1000).toString();
	const cleanSubfolder = folder.replace(/^\/+|\/+$/g, "");
	const targetFolder = cleanSubfolder
		? `${cfg.baseFolder}/${cleanSubfolder}`
		: cfg.baseFolder;

	const { resourceType, transformation } = getCloudinaryTransformation(mimeType, preset);
	const baseName = path.basename(fileName, path.extname(fileName)).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 60);
	const publicId = `${baseName}_${Date.now()}`;

	const signParams: Record<string, string> = {
		folder: targetFolder,
		public_id: publicId,
		timestamp,
	};
	if (transformation) {
		signParams.transformation = transformation;
	}

	const toSign = Object.keys(signParams)
		.sort()
		.map((k) => `${k}=${signParams[k]}`)
		.join("&");

	const signature = createHash("sha1")
		.update(`${toSign}${cfg.apiSecret}`)
		.digest("hex");

	const formData = new FormData();
	const blob = new Blob([new Uint8Array(buffer)], { type: mimeType });
	formData.append("file", blob, fileName);
	formData.append("api_key", cfg.apiKey);
	formData.append("timestamp", timestamp);
	formData.append("signature", signature);
	formData.append("folder", targetFolder);
	formData.append("public_id", publicId);
	if (transformation) {
		formData.append("transformation", transformation);
	}

	const endpoint = `https://api.cloudinary.com/v1_1/${cfg.cloudName}/${resourceType}/upload`;
	const res = await fetch(endpoint, {
		method: "POST",
		body: formData,
		signal: AbortSignal.timeout(15_000),
	});

	if (!res.ok) {
		const errBody = await res.text().catch(() => "");
		throw new Error(`Cloudinary upload failed (${res.status}): ${errBody.slice(0, 250)}`);
	}

	const data = (await res.json()) as {
		secure_url: string;
		public_id: string;
		bytes?: number;
		format?: string;
	};

	return {
		storagePath: data.secure_url,
		publicUrl: data.secure_url,
		size: data.bytes ?? buffer.length,
		mimeType,
		driver: "cloudinary",
		publicId: data.public_id,
	};
}

/**
 * Standard AWS Signature Version 4 signer for S3 / Cloudflare R2 REST PUT.
 * Requires 0 external npm dependencies, works natively in Node.js and Bun.
 */
function signAwsV4(
	method: string,
	url: URL,
	headers: Record<string, string>,
	payloadHash: string,
	cfg: StorageConfig,
	dateIso: string,
	dateStamp: string,
): string {
	const region = cfg.region || "auto";
	const service = "s3";

	const sortedHeaderKeys = Object.keys(headers)
		.map((k) => k.toLowerCase())
		.sort();
	const canonicalHeaders = sortedHeaderKeys
		.map((k) => `${k}:${headers[k].trim()}\n`)
		.join("");
	const signedHeaders = sortedHeaderKeys.join(";");

	const canonicalRequest = [
		method,
		url.pathname,
		url.search ? url.search.slice(1) : "",
		canonicalHeaders,
		signedHeaders,
		payloadHash,
	].join("\n");

	const algorithm = "AWS4-HMAC-SHA256";
	const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
	const hashedCanonicalRequest = createHash("sha256")
		.update(canonicalRequest, "utf8")
		.digest("hex");
	const stringToSign = [
		algorithm,
		dateIso,
		credentialScope,
		hashedCanonicalRequest,
	].join("\n");

	function hmac(key: Buffer | string, data: string): Buffer {
		return createHmac("sha256", key).update(data, "utf8").digest();
	}

	const kDate = hmac(`AWS4${cfg.secretAccessKey}`, dateStamp);
	const kRegion = hmac(kDate, region);
	const kService = hmac(kRegion, service);
	const kSigning = hmac(kService, "aws4_request");
	const signature = createHmac("sha256", kSigning)
		.update(stringToSign, "utf8")
		.digest("hex");

	return `${algorithm} Credential=${cfg.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
}

/**
 * Uploads a binary buffer to Cloudflare R2 / AWS S3 using REST API.
 */
async function uploadToS3(
	key: string,
	buffer: Buffer,
	mimeType: string,
	cfg: StorageConfig,
): Promise<StorageUploadResult> {
	const rawEndpoint =
		cfg.endpoint?.replace(/\/$/, "") || `https://${cfg.bucketName}.s3.amazonaws.com`;
	const endpointUrl = new URL(rawEndpoint);

	let fullPath = `/${cfg.bucketName}/${key.replace(/^\//, "")}`;
	if (endpointUrl.hostname.includes(cfg.bucketName || "")) {
		fullPath = `/${key.replace(/^\//, "")}`;
	}

	const uploadUrl = new URL(fullPath, endpointUrl.origin);
	const now = new Date();
	const dateIso = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
	const dateStamp = dateIso.slice(0, 8);
	const payloadHash = createHash("sha256").update(buffer).digest("hex");

	const headers: Record<string, string> = {
		host: uploadUrl.host,
		"content-type": mimeType,
		"content-length": String(buffer.length),
		"x-amz-date": dateIso,
		"x-amz-content-sha256": payloadHash,
		"cache-control": "public, max-age=31536000, immutable",
	};

	const authorization = signAwsV4(
		"PUT",
		uploadUrl,
		headers,
		payloadHash,
		cfg,
		dateIso,
		dateStamp,
	);
	headers.authorization = authorization;

	const res = await fetch(uploadUrl.toString(), {
		method: "PUT",
		headers,
		body: new Uint8Array(buffer),
		signal: AbortSignal.timeout(15_000),
	});

	if (!res.ok) {
		const errText = await res.text().catch(() => "");
		throw new Error(`S3/R2 upload failed (${res.status}): ${errText.slice(0, 200)}`);
	}

	const publicUrl = cfg.publicBaseUrl
		? `${cfg.publicBaseUrl}/${key.replace(/^\//, "")}`
		: uploadUrl.toString();

	return {
		storagePath: publicUrl,
		publicUrl,
		size: buffer.length,
		mimeType,
		driver: "s3_r2",
	};
}

function resolveProviderOrder(): StorageDriver[] {
	const explicit = process.env.STORAGE_PROVIDER?.trim().toLowerCase();
	if (explicit === "local" || explicit === "local_disk") {
		return ["local_disk"];
	}
	if (explicit === "s3" || explicit === "r2" || explicit === "s3_r2") {
		return ["s3_r2", "cloudinary", "local_disk"];
	}
	if (explicit === "cloudinary") {
		return ["cloudinary", "s3_r2", "local_disk"];
	}
	return ["cloudinary", "s3_r2", "local_disk"];
}

/**
 * Switchable Universal Media Storage Handler:
 * Routes uploads to the configured STORAGE_PROVIDER (cloudinary -> s3_r2 -> local_disk).
 * Switching providers in the future only requires updating STORAGE_PROVIDER in .env.
 */
export async function storeMedia(
	options: StoreMediaOptions,
): Promise<StorageUploadResult> {
	const {
		folder,
		fileName,
		buffer,
		mimeType,
		localRoot = path.join(process.cwd(), "uploads", folder),
		preset = "default",
	} = options;

	const order = resolveProviderOrder();
	const key = `${folder.replace(/^\/+|\/+$/g, "")}/${fileName.replace(/^\/+/, "")}`;

	for (const driver of order) {
		if (driver === "cloudinary") {
			const cfg = getCloudinaryConfig();
			if (cfg) {
				try {
					return await uploadToCloudinary(
						folder,
						fileName,
						buffer,
						mimeType,
						preset,
						cfg,
					);
				} catch (err) {
					console.warn("[storage] Cloudinary upload error, trying fallback:", err);
				}
			}
		} else if (driver === "s3_r2") {
			const cfg = getS3Config();
			if (cfg) {
				try {
					return await uploadToS3(key, buffer, mimeType, cfg);
				} catch (err) {
					console.warn("[storage] S3/R2 upload error, trying fallback:", err);
				}
			}
		} else if (driver === "local_disk") {
			const absDir = path.dirname(path.join(localRoot, fileName));
			await mkdir(absDir, { recursive: true });
			const absFile = path.join(localRoot, fileName);
			await writeFile(absFile, buffer);

			return {
				storagePath: fileName,
				publicUrl: `/api/products/images/${encodeURIComponent(fileName)}`,
				size: buffer.length,
				mimeType,
				driver: "local_disk",
			};
		}
	}

	throw new Error("All storage drivers failed.");
}

/**
 * Backward-compatible helper used by product uploads and existing callers.
 */
export async function storeImageBinary(
	key: string,
	buffer: Buffer,
	mimeType: string,
	localRoot: string,
	options?: { folder?: string; preset?: MediaPreset },
): Promise<StorageUploadResult> {
	return storeMedia({
		folder: options?.folder || "products",
		fileName: key,
		buffer,
		mimeType,
		localRoot,
		preset: options?.preset || "product",
	});
}

/**
 * Server-side safety net: if any client or mutation submits a `data:image/...;base64,...`
 * or `data:video/...;base64,...` URI, automatically decode, compress, and upload it to
 * Cloudinary (or configured external storage) and return the CDN URL.
 * Already-hosted URLs (`https://...` or `/api/...`) are returned unchanged.
 */
export async function ensureStoredMediaUrl(
	value: string | null | undefined,
	options: { folder: string; preset?: MediaPreset; fileNamePrefix?: string },
): Promise<string | null> {
	if (!value) return value ?? null;
	const trimmed = value.trim();
	if (!trimmed.startsWith("data:")) {
		return trimmed;
	}

	const match = trimmed.match(/^data:([^;]+);base64,([\s\S]+)$/);
	if (!match) {
		return trimmed;
	}

	const mimeType = match[1].toLowerCase();
	const base64Body = match[2];
	const buffer = Buffer.from(base64Body, "base64");
	if (buffer.length === 0) {
		return null;
	}

	const extMap: Record<string, string> = {
		"image/jpeg": ".jpg",
		"image/jpg": ".jpg",
		"image/png": ".png",
		"image/webp": ".webp",
		"image/gif": ".gif",
		"image/svg+xml": ".svg",
		"video/mp4": ".mp4",
		"video/webm": ".webm",
		"application/pdf": ".pdf",
	};
	const ext = extMap[mimeType] || ".bin";
	const prefix = options.fileNamePrefix || options.folder.replace(/[^a-z0-9_-]/gi, "_");
	const fileName = `${prefix}_${Date.now()}${ext}`;

	try {
		const res = await storeMedia({
			folder: options.folder,
			fileName,
			buffer,
			mimeType,
			preset: options.preset || "default",
		});
		if (isExternalDriver(res.driver)) {
			return res.publicUrl;
		}
	} catch (err) {
		console.warn("[storage] ensureStoredMediaUrl upload failed, keeping original:", err);
	}

	return trimmed;
}
