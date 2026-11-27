import { db } from "@/lib/db";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./db/schema";

const DATABASE_URL = process.env.DATABASE_URL || "";
const RAW_AUDIT_URL = process.env.AUDIT_DATABASE_URL?.trim();

function normalizePgUrl(rawUrl: string): string {
	let cleanUrl = rawUrl
		.replace(/^"|"$/g, "")
		.replace(/[?&]sslmode=[^&]+/g, (match) =>
			match.startsWith("?") ? "?" : "",
		)
		.replace(/\?$/, "")
		.replace(/\?&/, "?");

	try {
		const dbUrlParsed = new URL(cleanUrl);
		if (
			dbUrlParsed.hostname.endsWith(".neon.tech") &&
			!dbUrlParsed.hostname.includes("-pooler")
		) {
			const hostParts = dbUrlParsed.hostname.split(".");
			hostParts[0] = `${hostParts[0]}-pooler`;
			dbUrlParsed.hostname = hostParts.join(".");
			cleanUrl = dbUrlParsed.toString();
		}
	} catch {
		// Fall back to cleanUrl if URL parsing fails
	}
	return cleanUrl;
}

export const isSplitAuditDb = Boolean(
	!process.env.BUN_TEST &&
		process.env.NODE_ENV !== "test" &&
		RAW_AUDIT_URL &&
		normalizePgUrl(RAW_AUDIT_URL) !== normalizePgUrl(DATABASE_URL),
);

declare global {
	var _evalunaAuditSql: ReturnType<typeof postgres> | undefined;
	var _evalunaAuditDb: ReturnType<typeof drizzle<typeof schema>> | undefined;
	var _evalunaAuditSchemaReady: Promise<void> | undefined;
}

if (isSplitAuditDb && RAW_AUDIT_URL && !globalThis._evalunaAuditDb) {
	const cleanUrl = normalizePgUrl(RAW_AUDIT_URL);
	const sqlClient = postgres(cleanUrl, {
		max: 5,
		idle_timeout: 20,
		connect_timeout: 10,
		prepare: false,
		ssl: { rejectUnauthorized: false },
	});
	globalThis._evalunaAuditSql = sqlClient;
	globalThis._evalunaAuditDb = drizzle(sqlClient, { schema });
}

export const auditDb =
	isSplitAuditDb && globalThis._evalunaAuditDb ? globalThis._evalunaAuditDb : db;

/**
 * Ensures audit_logs and event_logs tables exist on the secondary auditDb
 * (without cross-DB foreign keys) so a fresh 2nd Supabase DB works out-of-the-box.
 */
export function ensureAuditDbSchema(): Promise<void> {
	if (!isSplitAuditDb || !globalThis._evalunaAuditSql) {
		return Promise.resolve();
	}
	if (!globalThis._evalunaAuditSchemaReady) {
		const sql = globalThis._evalunaAuditSql;
		globalThis._evalunaAuditSchemaReady = (async () => {
			try {
				await sql`
					CREATE TABLE IF NOT EXISTS audit_logs (
						id SERIAL PRIMARY KEY,
						user_id INTEGER,
						action VARCHAR(100) NOT NULL,
						entity_type VARCHAR(100) NOT NULL,
						entity_id INTEGER,
						old_values JSONB,
						new_values JSONB,
						ip_address VARCHAR(45),
						user_agent TEXT,
						created_at TIMESTAMP DEFAULT NOW()
					)
				`;
				await sql`CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at DESC)`;
				await sql`CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs (entity_type, entity_id)`;
				await sql`
					CREATE TABLE IF NOT EXISTS event_logs (
						id SERIAL PRIMARY KEY,
						branch_id INTEGER,
						user_id VARCHAR(255),
						severity VARCHAR(20) NOT NULL DEFAULT 'info',
						category VARCHAR(50) NOT NULL,
						event VARCHAR(255) NOT NULL,
						message TEXT,
						metadata JSONB,
						duration_ms INTEGER,
						status_code INTEGER,
						ip_address VARCHAR(45),
						user_agent TEXT,
						created_at TIMESTAMP NOT NULL DEFAULT NOW()
					)
				`;
				await sql`CREATE INDEX IF NOT EXISTS idx_event_logs_created_at ON event_logs (created_at DESC)`;
			} catch (err) {
				console.warn("[auditDb] Non-critical schema bootstrap notice:", err);
			}
		})();
	}
	return globalThis._evalunaAuditSchemaReady;
}
