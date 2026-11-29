import { getPermissionsForRole, normalizeRole } from "@evaluna/db";
import {
	roles as rolesTable,
	session as sessionTable,
	staff as staffTable,
	userRoles as userRolesTable,
	user as userTable,
} from "@evaluna/db/schema";
import { and, desc, eq, get, gte, isNotNull, or, sql } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { auth } from "./auth";
import { db } from "./db";
import { getCanonicalDashboardRoute, type RoleName } from "./rbac-config";
import {
	type CachedSession as BaseCachedSession,
	getCachedSessionAsync,
	setCachedSession,
} from "./session-cache";
import {
	TRUSTED_DEVICE_COOKIE_NAME,
	verify2FAToken,
	verifyTrustedDeviceToken,
} from "./trusted-device";

// ─────────────────────────────────────────────────────────────────────────────
// Type Definitions
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Defines the structure of the enriched user session cache object.
 * This mirrors the structure of TRPCContext.user.
 */
export type CachedSession = {
	userId: string;
	email: string;
	name: string;
	status: "PENDING" | "ACTIVE" | "INACTIVE" | "LOCKED" | "SUSPENDED";
	forcePasswordChange: boolean;
	isSuperadmin: boolean;
	branchId: number | null;
	warehouseId: number | null;
	staff: {
		id: number;
		name: string;
		staffCode: string;
		branchId: number | null;
	} | null;
	primaryRole: {
		name: string;
		dashboardRoute: string;
		permissions: string[];
	} | null;
	roles: {
		name: string;
		dashboardRoute: string;
		permissions: string[];
	}[];
	permissions: string[];
	canonicalDashboardRoute: string;
	expiresAt: Date;
};

// ─────────────────────────────────────────────────────────────────────────────
// Utility Functions
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Parses the Better Auth session token from headers and cookies.
 * Supports production Vercel HTTPS cookie prefixes (__Secure-, __Host-, etc.)
 */
async function getSessionToken(): Promise<string | null> {
	try {
		const cookieStore = await cookies();
		const token =
			cookieStore.get("evaluna.session_token")?.value ||
			cookieStore.get("__Secure-evaluna.session_token")?.value ||
			cookieStore.get("better-auth.session_token")?.value ||
			cookieStore.get("__Secure-better-auth.session_token")?.value ||
			cookieStore.get("better_auth.session_token")?.value ||
			cookieStore.get("__Secure-better_auth.session_token")?.value;

		if (token) return token;

		// Fallback: search for any cookie ending with or containing "session_token"
		const allCookies = cookieStore.getAll();
		const found = allCookies.find(
			(c) =>
				c.name.endsWith("session_token") || c.name.includes("session_token"),
		);

		return found?.value || null;
	} catch (err) {
		console.warn(
			"[auth-guard] getSessionToken error (cookies() probably called outside request context):",
			err,
		);
		return null;
	}
}

/**
 * Gets the fully enriched auth user including roles, permissions, and staff data.
 * Uses LRU cache and DB fallback to guarantee 100% session availability.
 */
export async function getAuthUser(
	req?: Request,
): Promise<CachedSession | null> {
	let token = await getSessionToken();

	// Also try to read cookie from the raw Request object (for Vercel/serverless)
	if (!token && req) {
		const cookieHeader = req.headers.get("cookie") || "";
		const matches = [
			"evaluna.session_token",
			"better-auth.session_token",
			"better_auth.session_token",
			"__Secure-evaluna.session_token",
			"__Secure-better-auth.session_token",
			"__Host-evaluna.session_token",
		];
		for (const name of matches) {
			const encoded = encodeURIComponent(name).replace(/%20/g, "+");
			const pattern = new RegExp(`(?:^|;\\s*)(?:${name}|${encoded})=([^;]+)`);
			const m = cookieHeader.match(pattern);
			if (m?.[1]) {
				token = decodeURIComponent(m[1]);
				break;
			}
		}
		// Generic fallback: any cookie value containing "session_token"
		if (!token) {
			const parts = cookieHeader.split(";");
			for (const part of parts) {
				const [k, v] = part.trim().split("=");
				if (
					k &&
					(k.endsWith("session_token") || k.includes("session_token")) &&
					v
				) {
					token = decodeURIComponent(v);
					break;
				}
			}
		}
	}

	if (!token) return null;

	// 1. Check L1 in-memory + L2 Upstash Redis session cache
	const cached = (await getCachedSessionAsync(token)) as unknown as CachedSession | undefined;
	if (cached) {
		if (new Date() > cached.expiresAt) return null;

		// Check basic status on cached object before returning (faster)
		if (
			cached.status === "INACTIVE" ||
			cached.status === "LOCKED" ||
			cached.status === "SUSPENDED"
		) {
			return null;
		}

		// Enforce 2FA barrier on cached sessions
		const cachedEmail = (cached.email || "").toLowerCase().trim();
		const isSeed =
			cachedEmail.endsWith("@evaluna.dev") || cachedEmail.endsWith("@evaluna.com");

		if (!isSeed) {
			let is2FAVerified = false;
			try {
				const cookieStore = await cookies();
				const twoFAToken = cookieStore.get("evaluna_2fa_verified")?.value;
				const is2FAValid = verify2FAToken(twoFAToken, cached.userId);
				const deviceToken = cookieStore.get(TRUSTED_DEVICE_COOKIE_NAME)?.value;
				const isDeviceTrusted = verifyTrustedDeviceToken(deviceToken, cached.userId);
				is2FAVerified = is2FAValid || isDeviceTrusted;
			} catch {}

			if (!is2FAVerified && req) {
				const cookieHeader = req.headers.get("cookie") || "";
				const twoFAMatch = cookieHeader.match(/evaluna_2fa_verified=([^;]+)/);
				const is2FAValid = twoFAMatch?.[1]
					? verify2FAToken(decodeURIComponent(twoFAMatch[1]), cached.userId)
					: false;
				const deviceMatch = cookieHeader.match(/evaluna_trusted_device=([^;]+)/);
				const isDeviceTrusted = deviceMatch?.[1]
					? verifyTrustedDeviceToken(decodeURIComponent(deviceMatch[1]), cached.userId)
					: false;
				is2FAVerified = is2FAValid || isDeviceTrusted;
			}

			if (!is2FAVerified) {
				return null;
			}
		}

		return cached;
	}

	// 2. Fetch from Better Auth with Direct DB Fallback
	let authSession: {
		user: { id: string; email: string; name: string };
		session: { expiresAt: Date };
	} | null = null;

	try {
		const reqHeaders = await headers();
		authSession = (await auth.api.getSession({
			headers: reqHeaders,
		})) as any;
	} catch (err) {
		console.warn(
			"[auth-guard] auth.api.getSession error, checking DB session table directly:",
			err,
		);
	}

	// Direct DB lookup fallback for production environments (e.g. Vercel serverless)
	if (!authSession?.user || !authSession?.session) {
		const tokenOnly = token.split(".")[0];
		const dbSession = await db.query.session.findFirst({
			where: and(
				or(eq(sessionTable.token, token), eq(sessionTable.token, tokenOnly)),
				gte(sessionTable.expiresAt, new Date()),
			),
			with: {
				user: true,
			},
		});

		if (dbSession?.user) {
			authSession = {
				user: {
					id: dbSession.userId,
					email: dbSession.user.email,
					name: dbSession.user.name,
				},
				session: {
					expiresAt: dbSession.expiresAt,
				},
			};
		}
	}

	if (!authSession?.user || !authSession?.session) {
		console.error("[auth-guard] Invalid or expired session for token:", token);
		return null;
	}

	// 3. Resolve user details, linked staff record, and roles using flat SQL queries
	// Avoiding nested lateral joins (json_build_array) which PgBouncer pooler rejects under high concurrency/pooling
	let dbUser: any = null;
	let linkedStaff: any = null;
	let userRoleRows: { roleId: number; roleName: string; permissions: any }[] = [];

	try {
		const [userRow] = await db
			.select({
				id: userTable.id,
				email: userTable.email,
				name: userTable.name,
				status: userTable.status,
				force_password_change: userTable.force_password_change,
				is_superadmin: userTable.is_superadmin,
				branch_id: userTable.branch_id,
				warehouse_id: userTable.warehouse_id,
				locked_until: userTable.locked_until,
				staff_id: userTable.staff_id,
			})
			.from(userTable)
			.where(eq(userTable.id, authSession.user.id))
			.limit(1);

		if (!userRow) {
			console.error("[auth-guard] dbUser not found for id:", authSession.user.id);
			return null;
		}
		dbUser = userRow;

		// Fetch linked staff record directly
		if (dbUser.staff_id) {
			const [staffRow] = await db
				.select({
					id: staffTable.id,
					name: staffTable.name,
					staff_code: staffTable.staff_code,
					branch_id: staffTable.branch_id,
					role: staffTable.role,
				})
				.from(staffTable)
				.where(eq(staffTable.id, dbUser.staff_id))
				.limit(1);
			if (staffRow) {
				linkedStaff = staffRow;
			}
		}

		// Fetch user roles directly
		const rows = await db
			.select({
				roleId: userRolesTable.role_id,
				roleName: rolesTable.name,
				permissions: rolesTable.permissions,
			})
			.from(userRolesTable)
			.innerJoin(rolesTable, eq(userRolesTable.role_id, rolesTable.id))
			.where(eq(userRolesTable.user_id, authSession.user.id));
		userRoleRows = rows;
	} catch (dbErr) {
		console.error("[auth-guard] Error fetching user profile:", dbErr);
		return null;
	}

	// 4. Enforce security checks on the live user record (Requirement 7)
	const now = new Date();
	if (
		dbUser.status === "INACTIVE" ||
		dbUser.status === "SUSPENDED" ||
		(dbUser.locked_until && new Date(dbUser.locked_until) > now)
	) {
		console.error(
			`[auth-guard] Login denied due to status: ${dbUser.status} / locked: ${dbUser.locked_until}`,
		);
		return null;
	}

	// 4.5. Enforce 2FA barrier: non-seed sessions must complete 2FA before accessing ERP context
	const userEmail = (dbUser.email || "").toLowerCase().trim();
	const isSeedAccount =
		userEmail.endsWith("@evaluna.dev") || userEmail.endsWith("@evaluna.com");

	if (!isSeedAccount) {
		let is2FAVerified = false;
		try {
			const cookieStore = await cookies();
			const twoFAToken = cookieStore.get("evaluna_2fa_verified")?.value;
			const is2FAValid = verify2FAToken(twoFAToken, dbUser.id);
			const deviceToken = cookieStore.get(TRUSTED_DEVICE_COOKIE_NAME)?.value;
			const isDeviceTrusted = verifyTrustedDeviceToken(deviceToken, dbUser.id);
			is2FAVerified = is2FAValid || isDeviceTrusted;
		} catch {}

		if (!is2FAVerified && req) {
			const cookieHeader = req.headers.get("cookie") || "";
			const twoFAMatch = cookieHeader.match(/evaluna_2fa_verified=([^;]+)/);
			const is2FAValid = twoFAMatch?.[1]
				? verify2FAToken(decodeURIComponent(twoFAMatch[1]), dbUser.id)
				: false;
			const deviceMatch = cookieHeader.match(/evaluna_trusted_device=([^;]+)/);
			const isDeviceTrusted = deviceMatch?.[1]
				? verifyTrustedDeviceToken(decodeURIComponent(deviceMatch[1]), dbUser.id)
				: false;
			is2FAVerified = is2FAValid || isDeviceTrusted;
		}

		if (!is2FAVerified) {
			console.warn(
				`[auth-guard] 2FA required but not verified for user ${userEmail}`,
			);
			return null;
		}
	}

	// 5. Resolve Roles, Permissions, and Dashboard Route (Requirements 4, 5, 8)
	if (!linkedStaff && dbUser.email) {
		const cleanEmail = dbUser.email.trim().toLowerCase();
		try {
			const [fallbackStaff] = await db
				.select({
					id: staffTable.id,
					name: staffTable.name,
					staff_code: staffTable.staff_code,
					branch_id: staffTable.branch_id,
					role: staffTable.role,
				})
				.from(staffTable)
				.where(
					or(
						eq(staffTable.email, dbUser.email),
						eq(staffTable.email, cleanEmail),
						sql`LOWER(TRIM(${staffTable.email})) = ${cleanEmail}`,
					),
				)
				.limit(1);
			if (fallbackStaff) {
				linkedStaff = fallbackStaff;
			}
		} catch (err) {
			console.warn("[auth-guard] Fallback staff lookup error:", err);
		}
	}

	const rolesList =
		(userRoleRows || [])
			.filter((ur) => ur && ur.roleName)
			.map((ur) => {
				const norm = normalizeRole(ur.roleName);
				return {
					name: norm as RoleName,
					permissions: getPermissionsForRole(norm as any) as string[],
					dashboardRoute: getCanonicalDashboardRoute(norm),
				};
			}) ?? [];

	// Fallback to linked staff role if no explicit userRoles exist
	if (rolesList.length === 0 && linkedStaff?.role) {
		const normStaff = normalizeRole(linkedStaff.role);
		rolesList.push({
			name: normStaff as RoleName,
			permissions: getPermissionsForRole(normStaff as any) as string[],
			dashboardRoute: getCanonicalDashboardRoute(normStaff),
		});
	}

	// Fallback to user.role column if set directly on user table
	if (rolesList.length === 0 && (dbUser as any).role) {
		const normUserRole = normalizeRole((dbUser as any).role);
		if (normUserRole && normUserRole !== "customer") {
			rolesList.push({
				name: normUserRole as RoleName,
				permissions: getPermissionsForRole(normUserRole as any) as string[],
				dashboardRoute: getCanonicalDashboardRoute(normUserRole),
			});
		}
	}

	// Fallback heuristic: detect operational roles from email identifier (e.g. loader@evaluna.com, driver@...)
	if (rolesList.length === 0 && dbUser.email) {
		const emailLower = dbUser.email.toLowerCase();
		let detectedRole: RoleName | null = null;
		if (emailLower.includes("loader")) detectedRole = "loader" as RoleName;
		else if (emailLower.includes("driver") || emailLower.includes("delivery")) detectedRole = "driver" as RoleName;
		else if (emailLower.includes("picker")) detectedRole = "picker" as RoleName;
		else if (emailLower.includes("packer")) detectedRole = "packer" as RoleName;
		else if (emailLower.includes("putter")) detectedRole = "putter" as RoleName;
		else if (emailLower.includes("checker")) detectedRole = "checker" as RoleName;
		else if (emailLower.includes("auditor")) detectedRole = "auditor" as RoleName;
		else if (emailLower.includes("manager")) detectedRole = "manager" as RoleName;
		else if (emailLower.includes("admin")) detectedRole = "admin" as RoleName;
		else if (emailLower.includes("hr")) detectedRole = "hr" as RoleName;
		else if (emailLower.includes("finance") || emailLower.includes("account")) detectedRole = "finance" as RoleName;
		else if (emailLower.includes("sales") || emailLower.includes("cashier") || emailLower.includes("biller")) detectedRole = "sales_person" as RoleName;

		if (detectedRole) {
			const normDetected = normalizeRole(detectedRole);
			rolesList.push({
				name: normDetected as RoleName,
				permissions: getPermissionsForRole(normDetected as any) as string[],
				dashboardRoute: getCanonicalDashboardRoute(normDetected),
			});
		}
	}

	// Fallback to customer if neither userRoles nor staff role exist
	if (rolesList.length === 0 && !dbUser.is_superadmin) {
		rolesList.push({
			name: "customer" as RoleName,
			permissions: getPermissionsForRole("customer" as any) as string[],
			dashboardRoute: getCanonicalDashboardRoute("customer"),
		});
	}

	// Use a Set to aggregate unique permissions
	const aggregatedPermissions = new Set<string>();
	rolesList.forEach((role) => {
		role.permissions.forEach((p) => aggregatedPermissions.add(p));
	});

	// Super Admin bypass
	if (dbUser.is_superadmin) {
		rolesList.unshift({
			name: "Super Admin" as RoleName,
			permissions: [], // Permissions are implicitly all, but we don't need to load all of them
			dashboardRoute: getCanonicalDashboardRoute("Super Admin"),
		});
	}

	const primaryRole = rolesList[0] || null;
	const canonicalDashboardRoute = primaryRole?.dashboardRoute ?? "/dashboard";

	// 6. Build enriched session (CachedSession)
	const enriched: CachedSession = {
		userId: dbUser.id,
		email: dbUser.email,
		name: dbUser.name,
		status: dbUser.status as CachedSession["status"],
		forcePasswordChange: dbUser.force_password_change ?? false,
		isSuperadmin: dbUser.is_superadmin ?? false,
		branchId: dbUser.branch_id ?? linkedStaff?.branch_id ?? null,
		warehouseId: dbUser.warehouse_id ?? null,
		staff: linkedStaff
			? {
					id: linkedStaff.id,
					name: linkedStaff.name,
					staffCode: linkedStaff.staff_code || `STF-${linkedStaff.id}`,
					branchId: linkedStaff.branch_id ?? null,
				}
			: null,
		primaryRole: primaryRole,
		roles: rolesList,
		permissions: Array.from(aggregatedPermissions),
		canonicalDashboardRoute: canonicalDashboardRoute,
		expiresAt: authSession.session.expiresAt,
	};

	// 7. Cache (L1 + L2 Redis) and return
	setCachedSession(token, enriched as unknown as BaseCachedSession);
	return enriched;
}
