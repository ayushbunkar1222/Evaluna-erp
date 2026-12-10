import { useEffect, useState } from "react";
import type { Session, User } from "@/lib/auth-client";
import { authClient } from "@/lib/auth-client";

interface ExtendedUser extends User {
	role?: string;
	isSuperadmin?: boolean;
}

type CachedSessionData = {
	session: Session;
	user: ExtendedUser;
} | null;

const SESSION_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes client session cache
let cachedSessionData: CachedSessionData | undefined;
let cachedSessionTimestamp = 0;
let inFlightSessionRequest: Promise<CachedSessionData> | null = null;

export function clearClientSessionCache() {
	cachedSessionData = undefined;
	cachedSessionTimestamp = 0;
	inFlightSessionRequest = null;
}

function isSessionCacheValid(): boolean {
	if (cachedSessionData === undefined) return false;
	if (Date.now() - cachedSessionTimestamp >= SESSION_CACHE_TTL_MS) return false;
	const exp = cachedSessionData?.session?.expiresAt;
	if (exp && new Date(exp).getTime() <= Date.now()) return false;
	return true;
}

async function fetchSharedSession(): Promise<CachedSessionData> {
	if (isSessionCacheValid()) {
		return cachedSessionData as CachedSessionData;
	}

	if (inFlightSessionRequest) {
		return inFlightSessionRequest;
	}

	inFlightSessionRequest = (async () => {
		try {
			const res = await authClient.getSession();
			const data = (res.data as CachedSessionData) || null;
			cachedSessionData = data;
			cachedSessionTimestamp = Date.now();
			return data;
		} catch (err) {
			console.error("Session fetch failed", err);
			cachedSessionData = undefined;
			cachedSessionTimestamp = 0;
			return null;
		} finally {
			inFlightSessionRequest = null;
		}
	})();

	return inFlightSessionRequest;
}

export function useSession() {
	const [session, setSession] = useState<CachedSessionData>(() =>
		isSessionCacheValid() ? (cachedSessionData as CachedSessionData) : null,
	);
	const [isLoading, setIsLoading] = useState(() => !isSessionCacheValid());

	useEffect(() => {
		let active = true;
		fetchSharedSession().then((data) => {
			if (!active) return;
			setSession(data);
			setIsLoading(false);
		});
		return () => {
			active = false;
		};
	}, []);

	return { session, isLoading };
}
