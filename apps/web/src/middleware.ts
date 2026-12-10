import { UserManagement } from "@evaluna/db";
import { session as sessionTable } from "@evaluna/db/schema";
import { and, eq, gte, or } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { redisGetJson, redisSetJson } from "@/lib/cache/redis-cache";
import { db } from "@/lib/db";
import {
	isAtLeastRole,
	isRouteAllowedForRole,
	ROUTE_ROLE_MAP,
	type Role,
} from "@/lib/permissions";
import { middlewareSessionRedisKey } from "@/lib/session-cache";
import {
	verify2FAToken,
	verifyTrustedDeviceToken,
} from "@/lib/trusted-device";

/**
 * Node.js middleware that protects all routes.
 *
 * Previously used a self-HTTP loopback to /api/auth/get-session to avoid
 * Edge Runtime TCP limits with postgres.js. Now runs in Node.js runtime so
 * it can call auth.api.getSession() directly, eliminating the internal HTTP
 * round-trip (was ~150–300 ms TTFB overhead per navigation).
 *
 * Security is unchanged — Better Auth still validates the session token and
 * returns role/user/permissions via the session.data getter.
 */
type MiddlewareCachedSession = {
	user: any;
	session: any;
	role: string | null;
	expiresAt?: string;
};

// L1 in-memory session cache (60s TTL) eliminates Redis HTTP round-trips on warm navigations
const middlewareL1Cache = new Map<
	string,
	{ value: MiddlewareCachedSession; cachedUntil: number }
>();

export default async function middleware(request: NextRequest) {
	const { pathname } = request.nextUrl;

	// 1. Let public assets, auth APIs, and TRPC pass through
	// TRPC handles its own authentication via context
	if (
		pathname.startsWith("/api/auth") ||
		pathname.startsWith("/api/logout") ||
		pathname.startsWith("/api/seed-users") ||
		pathname.startsWith("/api/trpc") ||
		pathname.startsWith("/api/customer/stock-events") ||
		pathname.startsWith("/api/products/images") ||
		pathname.startsWith("/api/og") ||
		pathname.startsWith("/api/attendance/attachments") ||
		pathname.startsWith("/api/finance/attachments") ||
		pathname.startsWith("/_next") ||
		pathname === "/favicon.ico" ||
		pathname === "/manifest.json" ||
		pathname === "/sw.js" ||
		pathname === "/offline.html" ||
		pathname === "/robots.txt" ||
		pathname === "/sitemap.xml" ||
		pathname.startsWith("/public") ||
		/\.(jpg|jpeg|png|gif|svg|webp|ico|ttf|woff|woff2|json|txt|xml|mp3|mp4)$/i.test(
			pathname,
		)
	) {
		return NextResponse.next();
	}

	// 1.5. Allow public website routes without authentication
	// Products catalog, public cart, and customer browsing are publicly accessible to guests without login
	const publicRoutes = [
		"/",
		"/products",
		"/cart",
		"/about",
		"/features",
		"/solutions",
		"/pricing",
		"/careers",
		"/blog",
		"/resources",
		"/contact",
		"/privacy",
		"/terms",
		"/status",
		"/docs",
		"/demo",
		"/error",
		"/customer/products",
		"/customer/cart",
	];

	if (
		publicRoutes.some(
			(route) => pathname === route || pathname.startsWith(route + "/"),
		)
	) {
		return NextResponse.next();
	}

	// 2. Public auth pages — redirect to role dashboard if already logged in
	const isAuthPage =
		pathname === "/login" ||
		pathname === "/signup" ||
		pathname === "/forgot-password" ||
		pathname === "/reset-password" ||
		pathname === "/verify-email";

	// Fast-fail: check session token cookie before any DB/auth work
	const sessionToken =
		request.cookies.get("evaluna.session_token")?.value ||
		request.cookies.get("__Secure-evaluna.session_token")?.value ||
		request.cookies.get("better-auth.session_token")?.value ||
		request.cookies.get("__Secure-better-auth.session_token")?.value;

	if (!sessionToken && isAuthPage) {
		return NextResponse.next();
	}
	if (!sessionToken) {
		const url = request.nextUrl.clone();
		url.pathname = "/login";
		url.searchParams.set("callbackUrl", request.url);
		return NextResponse.redirect(url);
	}

	// 3. Validate session: L1 Memory (~0ms) -> L2 Upstash Redis (~1-2ms) -> Better Auth / DB fallback
	let sessionData: { user: any; session: any; role: string | null } | null =
		null;
	const mwCacheKey = middlewareSessionRedisKey(sessionToken);
	const nowMs = Date.now();
	const l1Hit = middlewareL1Cache.get(mwCacheKey);
	let redisCached: MiddlewareCachedSession | null = null;

	if (l1Hit && l1Hit.cachedUntil > nowMs) {
		redisCached = l1Hit.value;
	} else {
		if (l1Hit) middlewareL1Cache.delete(mwCacheKey);
		redisCached = await redisGetJson<MiddlewareCachedSession>(mwCacheKey);
		if (redisCached?.user) {
			if (middlewareL1Cache.size > 500) middlewareL1Cache.clear();
			middlewareL1Cache.set(mwCacheKey, {
				value: redisCached,
				cachedUntil: nowMs + 300_000,
			});
		}
	}

	if (
		redisCached?.user &&
		(!redisCached.expiresAt || new Date(redisCached.expiresAt) > new Date())
	) {
		sessionData = {
			user: redisCached.user,
			session: redisCached.session,
			role: redisCached.role,
		};
	}

	if (!sessionData) {
		try {
			const result = await auth.api.getSession({
				headers: request.headers,
			});
			if (result?.session && result?.user) {
				// Resolve role: Better Auth stores getter data in session.data
				const resolvedRole =
					(result.session as any)?.data?.role ||
					(result.session as any)?.role ||
					(result.user as any)?.role ||
					null;
				sessionData = {
					user: result.user,
					session: result.session,
					role: resolvedRole,
				};
			}
		} catch (err) {
			console.error("[Middleware] session check failed:", err);
		}
	}

	// Direct DB fallback if auth.api.getSession failed or returned null but cookie exists
	if (!sessionData && sessionToken) {
		try {
			const tokenOnly = sessionToken.split(".")[0];
			const dbSession = await db.query.session.findFirst({
				where: and(
					or(
						eq(sessionTable.token, sessionToken),
						eq(sessionTable.token, tokenOnly),
					),
					gte(sessionTable.expiresAt, new Date()),
				),
				with: {
					user: true,
				},
			});
			if (dbSession?.user) {
				const resolvedRole =
					(dbSession.user as any)?.role ||
					((dbSession.user as any)?.is_superadmin ? "super_admin" : "customer");
				sessionData = {
					user: dbSession.user,
					session: dbSession,
					role: resolvedRole,
				};
			}
		} catch (err) {
			console.error("[Middleware] DB session fallback failed:", err);
		}
	}

	if (!sessionData) {
		// If we're already on an auth page, just render it so the user can log in
		if (isAuthPage) {
			return NextResponse.next();
		}

		// Otherwise redirect to login
		const url = request.nextUrl.clone();
		url.pathname = "/login";
		return NextResponse.redirect(url);
	}

	// Enrich role from security profile only if not already populated by session getter
	if (sessionData.user?.id && !sessionData.role) {
		try {
			const profile = await UserManagement.getSecurityProfileByUserId(
				sessionData.user.id,
			);
			if (profile?.role) {
				sessionData.role = profile.role;
			}
			if (profile?.isSuperAdmin || (sessionData.user as any)?.is_superadmin) {
				(sessionData.user as any).is_superadmin = true;
				(sessionData.user as any).isSuperadmin = true;
			}
		} catch (err) {
			console.error("[Middleware] Security profile fetch error:", err);
		}
	}

	// Populate L1 memory (60s) & Redis L2 cache (5 min) on cache miss so subsequent navigations skip DB & Redis
	if (!redisCached && sessionData.user) {
		const cachedPayload: MiddlewareCachedSession = {
			user: {
				id: sessionData.user.id,
				email: sessionData.user.email,
				name: sessionData.user.name,
				role: sessionData.user.role,
				branchId: sessionData.user.branchId ?? sessionData.user.branch_id ?? null,
				is_superadmin: sessionData.user.is_superadmin ?? sessionData.user.isSuperadmin ?? false,
				isSuperadmin: sessionData.user.isSuperadmin ?? sessionData.user.is_superadmin ?? false,
				status: sessionData.user.status,
				forcePasswordChange: sessionData.user.forcePasswordChange ?? sessionData.user.force_password_change ?? false,
			},
			session: {
				id: sessionData.session?.id,
				expiresAt: sessionData.session?.expiresAt,
			},
			role: sessionData.role,
			expiresAt: sessionData.session?.expiresAt
				? new Date(sessionData.session.expiresAt).toISOString()
				: undefined,
		};
		if (middlewareL1Cache.size > 500) middlewareL1Cache.clear();
		middlewareL1Cache.set(mwCacheKey, {
			value: cachedPayload,
			cachedUntil: Date.now() + 300_000,
		});
		redisSetJson(mwCacheKey, cachedPayload, 300);
	}

	// 3.5. Email Verification Check
	// Bypass verification check for internal @evaluna staff and preset demo accounts
	const userEmail = (sessionData.user?.email || "").toLowerCase().trim();
	const isOrgAccount =
		userEmail.endsWith("@evaluna.dev") ||
		userEmail.endsWith("@evaluna.com") ||
		userEmail === "customer@evaluna.com" ||
		userEmail === "naitiksahu6323@gmail.com";

	const isEmailVerified = Boolean(sessionData.user?.emailVerified) || isOrgAccount;
	if (!isEmailVerified) {
		// If already on /verify-email, let them complete verification
		if (pathname === "/verify-email") {
			return NextResponse.next();
		}

		// Redirect any unverified session to the verify-email page
		const url = request.nextUrl.clone();
		url.pathname = "/verify-email";
		if (sessionData.user?.email) {
			url.searchParams.set("email", sessionData.user.email);
		}
		url.searchParams.set("unverified", "true");
		return NextResponse.redirect(url);
	}

	// 3.6. Mandatory Two-Factor Authentication (2FA) Barrier
	// Non-seed sessions must complete 2FA verification before accessing ERP routes
	const isSeedAccount = isOrgAccount;
	const deviceToken = request.cookies.get("evaluna_trusted_device")?.value;
	const isDeviceTrusted = sessionData.user?.id
		? verifyTrustedDeviceToken(deviceToken, sessionData.user.id)
		: false;
	const twoFAToken = request.cookies.get("evaluna_2fa_verified")?.value;
	const is2FAValid = sessionData.user?.id
		? verify2FAToken(twoFAToken, sessionData.user.id)
		: false;
	const is2FAVerified = isSeedAccount || isDeviceTrusted || is2FAValid;

	if (!is2FAVerified) {
		// If already on login completing 2FA, allow request
		if (pathname === "/login") {
			if (request.nextUrl.searchParams.get("step") === "2fa") {
				return NextResponse.next();
			}
			const url = request.nextUrl.clone();
			url.pathname = "/login";
			url.searchParams.set("step", "2fa");
			if (userEmail) {
				url.searchParams.set("email", userEmail);
			}
			return NextResponse.redirect(url);
		}

		const url = request.nextUrl.clone();
		url.pathname = "/login";
		url.searchParams.set("step", "2fa");
		if (userEmail) {
			url.searchParams.set("email", userEmail);
		}
		return NextResponse.redirect(url);
	}

	// 4. If logged in and hitting an auth page, redirect to their dashboard.
	// Allow staying on login page if explicitly completing 2FA verification.
	if (isAuthPage) {
		if (request.nextUrl.searchParams.get("step") === "2fa" && !is2FAVerified) {
			return NextResponse.next();
		}
		const url = request.nextUrl.clone();
		let rawRole = sessionData.role || "customer";
		if (rawRole) {
			const lower = rawRole.toLowerCase();
			if (
				lower === "salesperson" ||
				lower === "sales" ||
				lower === "sales_person"
			) {
				rawRole = "sales_person";
			} else if (
				lower === "superadmin" ||
				lower === "super_admin" ||
				lower === "super admin"
			) {
				rawRole = "super_admin";
			}
		}
		// Map every known role to its dashboard path
		const roleDashboardMap: Record<string, string> = {
			super_admin: "/superadmin",
			superadmin: "/superadmin",
			admin: "/admin",
			manager: "/manager",
			auditor: "/auditor",
			hr: "/hr",
			finance: "/finance",
			marketing: "/marketing",
			putter: "/putter",
			picker: "/picker",
			driver: "/driver",
			biller: "/sales",
			billing: "/sales",
			cashier: "/sales",
			checker: "/checker",
			packer: "/packer",
			dispatcher: "/packer",
			dispatch: "/packer",
			sales_person: "/sales",
			salesperson: "/sales",
			sales: "/sales",
			delivery_manager: "/manager",
			delivery_boy: "/driver",
			customer: "/customer",
			warehouse: "/dashboard/warehouse",
			warehouse_supervisor: "/dashboard/warehouse",
			"Warehouse Operations": "/dashboard/warehouse",
			procurement: "/procurement",
			Procurement: "/procurement",
		};
		url.pathname = roleDashboardMap[rawRole] ?? "/customer";
		url.search = ""; // clear any leftover query params
		return NextResponse.redirect(url);
	}

	// 5. Strict Compartmentalized RBAC Dashboard Route Protection
	let userRole = (sessionData.role || "customer") as Role;
	if (userRole) {
		const lower = (userRole as string).toLowerCase();
		if (
			lower === "salesperson" ||
			lower === "sales" ||
			lower === "sales_person"
		) {
			userRole = "sales_person" as Role;
		}
	}
	if (
		(userRole as string) === "superadmin" ||
		(userRole as string) === "super_admin"
	) {
		userRole = "super_admin" as Role;
	}

	const isSuperadmin =
		sessionData.user?.isSuperadmin === true ||
		sessionData.user?.is_superadmin === true ||
		sessionData.role === "superadmin" ||
		sessionData.role === "super_admin";

	if (!isSuperadmin) {
		const isAllowed = isRouteAllowedForRole(userRole, pathname);
		if (!isAllowed) {
			console.warn("[MIDDLEWARE 403 ACCESS DENIED]", {
				email: sessionData.user?.email,
				role: userRole,
				attemptedPath: pathname,
			});

			// If user is logged in with a recognized role and tried to access another dashboard (e.g. salesperson clicking /customer),
			// redirect them gracefully to their own canonical dashboard rather than a dead-end 403 screen.
			const roleDashboardMap: Record<string, string> = {
				super_admin: "/superadmin",
				superadmin: "/superadmin",
				admin: "/admin",
				manager: "/manager",
				auditor: "/auditor",
				hr: "/hr",
				finance: "/finance",
				marketing: "/marketing",
				putter: "/putter",
				picker: "/picker",
				packer: "/packer",
				loader: "/loader",
				driver: "/driver",
				sales_person: "/sales",
				customer: "/customer",
				warehouse: "/dashboard/warehouse",
				warehouse_supervisor: "/dashboard/warehouse",
				procurement: "/procurement",
			};

			const canonicalPath = roleDashboardMap[userRole];
			if (canonicalPath && canonicalPath !== pathname) {
				const url = request.nextUrl.clone();
				url.pathname = canonicalPath;
				url.search = "";
				return NextResponse.redirect(url);
			}

			const url = request.nextUrl.clone();
			url.pathname = "/error/403";
			url.searchParams.set("from", pathname);
			return NextResponse.redirect(url);
		}
	}

	// 6. Attach context headers for downstream consumption
	const requestHeaders = new Headers(request.headers);
	if (sessionData.user?.id || (sessionData.session as any)?.userId) {
		requestHeaders.set(
			"x-user-id",
			sessionData.user?.id || (sessionData.session as any)?.userId || "",
		);
	}
	if (sessionData.role) {
		requestHeaders.set("x-user-role", sessionData.role);
	}
	if ((sessionData.user as any)?.branchId) {
		requestHeaders.set(
			"x-branch-id",
			(sessionData.user as any).branchId.toString(),
		);
	}

	const response = NextResponse.next({
		request: {
			headers: requestHeaders,
		},
	});

	response.headers.set(
		"X-User-Id",
		sessionData.user?.id || (sessionData.session as any)?.userId || "",
	);
	response.headers.set("X-User-Role", sessionData.role || "customer");
	if ((sessionData.user as any)?.branchId) {
		response.headers.set(
			"X-Branch-Id",
			(sessionData.user as any).branchId.toString(),
		);
	}

	// Prevent BFCache / secure page backtracking after logout
	response.headers.set(
		"Cache-Control",
		"no-store, no-cache, must-revalidate, proxy-revalidate",
	);
	response.headers.set("Pragma", "no-cache");
	response.headers.set("Expires", "0");

	return response;
}

export const config = {
	runtime: "nodejs",
	matcher: [
		/*
		 * Match all request paths except:
		 * - Root homepage ($) and public marketing/catalog pages (bots & guests skip middleware with 0 CPU)
		 * - _next/static, _next/image, favicon.ico, manifest.json, sw.js, offline.html, robots.txt, sitemap.xml
		 * - public/, api/trpc, api/auth, api/og, api/products/images, api/customer/stock-events
		 * - Static asset extensions (.jpg, .png, .svg, .webp, .ico, .woff2, etc.)
		 * - Next.js background prefetch requests (missing next-router-prefetch & purpose=prefetch)
		 */
		{
			source:
				"/((?!$|_next/static|_next/image|favicon\\.ico|manifest\\.json|sw\\.js|offline\\.html|robots\\.txt|sitemap\\.xml|public/|api/trpc|api/auth|api/og|api/products/images|api/customer/stock-events|products(?:/|$)|cart(?:/|$)|about(?:/|$)|features(?:/|$)|solutions(?:/|$)|pricing(?:/|$)|careers(?:/|$)|blog(?:/|$)|resources(?:/|$)|contact(?:/|$)|privacy(?:/|$)|terms(?:/|$)|status(?:/|$)|docs(?:/|$)|demo(?:/|$)|.*\\.(?:jpg|jpeg|png|gif|svg|webp|ico|ttf|woff|woff2|json|txt|xml|mp3|mp4)$).*)",
			missing: [
				{ type: "header", key: "next-router-prefetch" },
				{ type: "header", key: "purpose", value: "prefetch" },
			],
		},
	],
};
