/**
 * Lightweight Upstash Redis L2 Cache (Zero-Dependency REST API)
 * with Bounded In-Memory L1 Fallback.
 *
 * - If UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are set, shares
 *   cached semi-static data across all Vercel Serverless instances in ~1-5ms.
 * - If env vars are not yet configured, gracefully falls back to per-lambda
 *   in-memory TTL cache with zero errors.
 * - Automatically bypassed during automated tests (NODE_ENV === "test" / VITEST).
 */

interface MemoryEntry {
	value: unknown;
	expiresAt: number;
}

const MEMORY_CACHE_MAX_ENTRIES = 200;
const memoryCache = new Map<string, MemoryEntry>();

function isTestEnv(): boolean {
	return (
		process.env.NODE_ENV === "test" ||
		Boolean(process.env.VITEST) ||
		Boolean(process.env.JEST_WORKER_ID)
	);
}

function getUpstashConfig(): { url: string; token: string } | null {
	const url = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/$/, "");
	const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
	if (url && token) return { url, token };
	return null;
}

function setMemoryCache(key: string, value: unknown, ttlSeconds: number): void {
	if (memoryCache.size >= MEMORY_CACHE_MAX_ENTRIES) {
		const oldestKey = memoryCache.keys().next().value;
		if (oldestKey !== undefined) memoryCache.delete(oldestKey);
	}
	memoryCache.set(key, {
		value,
		expiresAt: Date.now() + ttlSeconds * 1000,
	});
}

async function upstashCommand<T = unknown>(
	args: (string | number)[],
): Promise<T | null> {
	const cfg = getUpstashConfig();
	if (!cfg) return null;

	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), 1500);
	try {
		const res = await fetch(cfg.url, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${cfg.token}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify(args),
			signal: controller.signal,
		});
		if (!res.ok) return null;
		const json = (await res.json()) as { result?: T };
		return json.result ?? null;
	} catch {
		return null;
	} finally {
		clearTimeout(timeout);
	}
}

export async function redisGetJson<T>(key: string): Promise<T | null> {
	if (isTestEnv()) return null;
	const raw = await upstashCommand<string>(["GET", key]);
	if (typeof raw !== "string") return null;
	try {
		return JSON.parse(raw) as T;
	} catch {
		return null;
	}
}

export function redisSetJson(
	key: string,
	value: unknown,
	ttlSeconds: number,
): void {
	if (isTestEnv()) return;
	try {
		void upstashCommand(["SET", key, JSON.stringify(value), "EX", ttlSeconds]);
	} catch {
		// Non-fatal
	}
}

export async function cachedQuery<T>(
	key: string,
	ttlSeconds: number,
	fetcher: () => Promise<T>,
): Promise<T> {
	if (isTestEnv()) {
		return fetcher();
	}

	// 1. L1 In-Memory Cache (0ms)
	const memHit = memoryCache.get(key);
	if (memHit && memHit.expiresAt > Date.now()) {
		return memHit.value as T;
	}

	// 2. L2 Upstash Redis Cache (~1-5ms cross-lambda)
	const redisHit = await redisGetJson<T>(key);
	if (redisHit !== null) {
		setMemoryCache(key, redisHit, Math.min(ttlSeconds, 60));
		return redisHit;
	}

	// 3. Origin DB Fetch + Populate L1 & L2
	const fresh = await fetcher();
	setMemoryCache(key, fresh, ttlSeconds);
	redisSetJson(key, fresh, ttlSeconds);

	return fresh;
}

export function clearMemoryCacheByPrefix(prefix: string): void {
	for (const key of memoryCache.keys()) {
		if (key.startsWith(prefix)) {
			memoryCache.delete(key);
		}
	}
}

export async function invalidateCache(...keys: string[]): Promise<void> {
	for (const k of keys) {
		memoryCache.delete(k);
	}
	if (isTestEnv() || keys.length === 0) return;

	try {
		await upstashCommand(["DEL", ...keys]);
	} catch {
		// Non-fatal
	}
}
