import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as authSchema from "./auth-schema";
import { ensureHeavyTableIndexes } from "./ensure-indexes";
import * as schema from "./schema";

const dnsCache = new Map<string, { address: string; expiry: number }>();
const DNS_CACHE_TTL_MS = 5 * 60 * 1000;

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

if (!process.env.DATABASE_URL) {
	throw new Error("DATABASE_URL is missing in environment variables.");
}

let cleanDbUrl = process.env.DATABASE_URL.replace(/^"|"$/g, "")
	.replace(/[?&]sslmode=[^&]+/g, (match) => (match.startsWith("?") ? "?" : ""))
	.replace(/\?$/, "")
	.replace(/\?&/, "?");

// Automatic Neon Connection Pooler Upgrade:
// In serverless environments (Vercel), routing through Neon's PgBouncer pooler (-pooler)
// reuses connections, drastically reducing database CPU load and handshake latency.
try {
	const dbUrlParsed = new URL(cleanDbUrl);
	if (
		dbUrlParsed.hostname.endsWith(".neon.tech") &&
		!dbUrlParsed.hostname.includes("-pooler")
	) {
		const hostParts = dbUrlParsed.hostname.split(".");
		hostParts[0] = `${hostParts[0]}-pooler`;
		dbUrlParsed.hostname = hostParts.join(".");
		cleanDbUrl = dbUrlParsed.toString();
	}
} catch {
	// Fall back to cleanDbUrl if URL parsing fails
}

// Global singleton to reuse connection pool across warm serverless function instances
declare global {
	var _evalunaPgPool: Pool | undefined;
}

const isCloudDb = Boolean(
	cleanDbUrl.includes(".neon.tech") ||
		cleanDbUrl.includes("supabase.co") ||
		cleanDbUrl.includes("pooler.supabase.com"),
);

const isServerless = Boolean(process.env.VERCEL || isCloudDb);
const shouldUseCustomLookup =
	!process.env.VERCEL && process.env.NODE_ENV !== "production";

const pool =
	globalThis._evalunaPgPool ??
	new Pool({
		connectionString: cleanDbUrl,
		max: isServerless ? 3 : 20, // Small pool for serverless, 20 for dedicated VPS PostgreSQL
		idleTimeoutMillis: 30000,
		connectionTimeoutMillis: 15000,
		...(isCloudDb ? { ssl: { rejectUnauthorized: false } } : {}),
		...(shouldUseCustomLookup ? ({ lookup: customLookup } as any) : {}),
	});

// Preserve connection pool across warm serverless Lambdas and dev restarts
globalThis._evalunaPgPool = pool;

export const db = drizzle(pool, { schema: { ...schema, ...authSchema } });

// Idempotently create composite indexes in background to keep queries under 2ms
ensureHeavyTableIndexes(db).catch(() => {});
