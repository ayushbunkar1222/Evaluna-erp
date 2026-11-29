import { createHash } from "node:crypto";
import { invalidateCache, redisGetJson, redisSetJson } from "./cache/redis-cache";
import type { Permission, Role } from "./permissions";

/**
 * Cached session payload that avoids hitting the DB
 * on every TRPC/Server Component request if not necessary.
 */
export interface CachedSession {
	userId: string;
	email: string;
	name: string;
	role: Role;
	branchId: number | null;
	isSuperadmin: boolean;
	isActive: boolean;
	permissions: Permission[];
	expiresAt: Date;
}

// Simple in-memory cache implementation to avoid external 'lru-cache' dependency
class SimpleCache<K, V> {
	private cache = new Map<K, { value: V; expiry: number }>();
	private max: number;
	private ttl: number;

	constructor(options: { max: number; ttl: number }) {
		this.max = options.max;
		this.ttl = options.ttl;
	}

	get(key: K): V | undefined {
		const entry = this.cache.get(key);
		if (!entry) return undefined;
		if (Date.now() > entry.expiry) {
			this.cache.delete(key);
			return undefined;
		}
		return entry.value;
	}

	set(key: K, value: V): void {
		if (this.cache.size >= this.max) {
			// Evict first key (oldest inserted)
			const firstKey = this.cache.keys().next().value;
			if (firstKey !== undefined) {
				this.cache.delete(firstKey);
			}
		}
		this.cache.set(key, {
			value,
			expiry: Date.now() + this.ttl,
		});
	}

	delete(key: K): void {
		this.cache.delete(key);
	}
}

// Global cache in server memory
// Caches session data by the Better Auth session token.
export const sessionCache = new SimpleCache<string, CachedSession>({
	max: 1000,
	ttl: 1000 * 60 * 5, // 5 minutes TTL
});

const SESSION_TTL_SECONDS = 300; // 5 minutes

export function sessionRedisKey(token: string): string {
	// Hash token so raw session tokens are never stored as plaintext Redis keys
	const digest = createHash("sha256").update(token).digest("hex").slice(0, 32);
	return `session:${digest}`;
}

export function middlewareSessionRedisKey(token: string): string {
	const tokenOnly = token.split(".")[0] || token;
	const digest = createHash("sha256")
		.update(tokenOnly)
		.digest("hex")
		.slice(0, 32);
	return `mw_session:${digest}`;
}

export function getCachedSession(token: string): CachedSession | undefined {
	return sessionCache.get(token);
}

export async function getCachedSessionAsync(
	token: string,
): Promise<CachedSession | undefined> {
	const l1 = sessionCache.get(token);
	if (l1) return l1;

	const l2 = await redisGetJson<CachedSession>(sessionRedisKey(token));
	if (!l2) return undefined;

	const hydrated: CachedSession = {
		...l2,
		expiresAt: new Date(l2.expiresAt),
	};
	if (new Date() > hydrated.expiresAt) {
		void invalidateCache(sessionRedisKey(token));
		return undefined;
	}
	sessionCache.set(token, hydrated);
	return hydrated;
}

export function setCachedSession(token: string, session: CachedSession): void {
	sessionCache.set(token, session);
	redisSetJson(sessionRedisKey(token), session, SESSION_TTL_SECONDS);
}

export function invalidateCachedSession(token: string): void {
	sessionCache.delete(token);
	void invalidateCache(
		sessionRedisKey(token),
		middlewareSessionRedisKey(token),
	);
}
