import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const DATABASE_URL = process.env.DATABASE_URL;

if (!DATABASE_URL) {
	throw new Error("DATABASE_URL is missing in environment variables.");
}

function normalizePgUrl(rawUrl: string): string {
	let cleanUrl = rawUrl
		.replace(/^"|"$/g, "")
		.replace(/[?&]sslmode=[^&]+/g, (match) =>
			match.startsWith("?") ? "?" : "",
		)
		.replace(/\?$/, "")
		.replace(/\?&/, "?");

	// Automatic Neon Connection Pooler Upgrade for serverless environments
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

const dnsCache = new Map<string, { address: string; expiry: number }>();
const DNS_CACHE_TTL_MS = 5 * 60 * 1000;

// DNS lookup fallback helper to bypass ISP/router DNS blocking (e.g. JioFiber query refused) in local dev
function customLookup(host: string, opt: any, cb: any) {
	if (typeof opt === "function") {
		cb = opt;
		opt = {};
	}
	// Fast-path for local PostgreSQL on VPS / localhost (avoid external 8.8.8.8 DNS query)
	if (host === "localhost" || host === "127.0.0.1" || host === "::1") {
		const ip = host === "::1" ? "::1" : "127.0.0.1";
		const family = host === "::1" ? 6 : 4;
		if (opt && opt.all) {
			return cb(null, [{ address: ip, family }]);
		}
		return cb(null, ip, family);
	}
	const cached = dnsCache.get(host);
	if (cached && cached.expiry > Date.now()) {
		if (opt && opt.all) {
			return cb(null, [{ address: cached.address, family: 4 }]);
		}
		return cb(null, cached.address, 4);
	}
	try {
		const req = typeof eval !== "undefined" ? eval("require") : null;
		const dns = req ? req("node:dns") : null;
		if (dns && typeof dns.setServers === "function") {
			try {
				dns.setServers(["8.8.8.8", "1.1.1.1", "8.8.4.4"]);
			} catch {}
		}
		if (dns && typeof dns.resolve4 === "function") {
			return dns.resolve4(host, (rErr: any, addrs: any) => {
				if (!rErr && addrs && addrs.length > 0) {
					dnsCache.set(host, {
						address: addrs[0],
						expiry: Date.now() + DNS_CACHE_TTL_MS,
					});
					if (opt && opt.all) {
						return cb(
							null,
							addrs.map((a: string) => ({ address: a, family: 4 })),
						);
					}
					return cb(null, addrs[0], 4);
				}
				if (typeof dns.lookup === "function") {
					return dns.lookup(host, opt, cb);
				}
				return cb(null, host);
			});
		}
	} catch {}
	return cb(null, host);
}

function createDrizzleInstance(rawUrl: string) {
	const cleanUrl = normalizePgUrl(rawUrl);
	const isCloudDb = Boolean(
		cleanUrl.includes(".neon.tech") ||
			cleanUrl.includes("supabase.co") ||
			cleanUrl.includes("pooler.supabase.com"),
	);
	const isServerless = Boolean(process.env.VERCEL || isCloudDb);
	// PgBouncer transaction poolers (Neon -pooler / Supabase :6543) do not support named prepared statements
	const isTransactionPooler =
		cleanUrl.includes("-pooler") ||
		cleanUrl.includes("pooler.supabase.com") ||
		/:6543(\/|$|\?)/.test(cleanUrl);
	// Use OS/VPC native DNS in Vercel/production (<1ms) instead of external 8.8.8.8 lookup
	const shouldUseCustomLookup =
		!process.env.VERCEL && process.env.NODE_ENV !== "production";

	const sqlClient = postgres(cleanUrl, {
		prepare: !isTransactionPooler,
		max: isServerless ? 3 : 20,
		idle_timeout: 30,
		connect_timeout: 15,
		...(isCloudDb ? { ssl: { rejectUnauthorized: false } } : {}),
		...(shouldUseCustomLookup ? { lookup: customLookup } : {}),
	});

	return {
		sqlClient,
		dbInstance: drizzle(sqlClient, { schema }),
	};
}

// Global singleton to reuse postgres connection pool across warm serverless functions
declare global {
	var _evalunaWebSql: ReturnType<typeof postgres> | undefined;
	var _evalunaWebDb: ReturnType<typeof drizzle<typeof schema>> | undefined;
	var _evalunaAuditSql: ReturnType<typeof postgres> | undefined;
	var _evalunaAuditDb: ReturnType<typeof drizzle<typeof schema>> | undefined;
	var _evalunaAuditSchemaReady: Promise<void> | undefined;
}

if (!globalThis._evalunaWebDb) {
	const { sqlClient, dbInstance } = createDrizzleInstance(DATABASE_URL);
	globalThis._evalunaWebSql = sqlClient;
	globalThis._evalunaWebDb = dbInstance;
}

export const db = globalThis._evalunaWebDb;

export { auditDb, ensureAuditDbSchema, isSplitAuditDb } from "@/lib/audit-db";

// re-export pglite instance for any code that needs direct access (null for postgres mode)
export const pglite = null;
