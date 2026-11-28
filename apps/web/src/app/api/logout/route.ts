import { type NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { invalidateCachedSession } from "@/lib/session-cache";

/**
 * /api/logout (GET & POST)
 *
 * Server-side logout handler that returns 200 OK properly.
 * Clears HttpOnly session cookies, invalidates in-memory session cache,
 * and calls Better Auth server-side signOut.
 *
 * - Returns 200 OK with HTML auto-redirect for browser GET navigations.
 * - Returns 200 OK with JSON for fetch/API calls.
 */

const COOKIE_NAMES = [
	"evaluna.session_token",
	"__Secure-evaluna.session_token",
	"evaluna.session_data",
	"__Secure-evaluna.session_data",
	"evaluna.dont_remember",
	"better-auth.session_token",
	"__Secure-better-auth.session_token",
	"evaluna_2fa_verified",
	"evaluna_trusted_device",
];

async function handleLogout(request: NextRequest) {
	// 1. Invalidate in-memory session cache immediately if token exists
	try {
		for (const name of COOKIE_NAMES) {
			const token = request.cookies.get(name)?.value;
			if (token) {
				invalidateCachedSession(token);
			}
		}
	} catch (cacheErr) {
		console.warn("[/api/logout] Cache invalidation warning:", cacheErr);
	}

	// 2. Call Better Auth's server-side signOut to invalidate DB session with a fast cutoff
	// so slow DB connections or cold starts never stall the logout response.
	try {
		const signOutPromise = auth.api.signOut({
			headers: request.headers,
		});
		await Promise.race([
			signOutPromise,
			new Promise((resolve) => setTimeout(resolve, 250)),
		]);
	} catch (err) {
		console.warn("[/api/logout] signOut notice:", err);
	}

	const acceptsHtml = request.headers.get("accept")?.includes("text/html");
	let response: NextResponse;

	if (acceptsHtml && request.method === "GET") {
		response = NextResponse.redirect(new URL("/login", request.url), 303);
	} else {
		response = NextResponse.json(
			{
				success: true,
				message: "Logged out successfully",
				redirectUrl: "/login",
			},
			{ status: 200 },
		);
	}

	// 3. Explicitly expire all known Better Auth & 2FA cookies as a safety net
	const isHttps = request.nextUrl.protocol === "https:";
	for (const name of COOKIE_NAMES) {
		response.cookies.set(name, "", {
			expires: new Date(0),
			path: "/",
			httpOnly: true,
			secure: isHttps,
			sameSite: "lax",
		});
	}

	// 4. Prevent caching of this API response without nuking the browser script/bundle cache
	response.headers.set(
		"Cache-Control",
		"no-store, no-cache, must-revalidate, proxy-revalidate",
	);
	response.headers.set("Pragma", "no-cache");
	response.headers.set("Expires", "0");

	return response;
}

export async function GET(request: NextRequest) {
	return handleLogout(request);
}

export async function POST(request: NextRequest) {
	return handleLogout(request);
}
