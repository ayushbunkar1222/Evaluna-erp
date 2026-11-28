/**
 * Evaluna ERP — Permission Architecture
 * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 * Single source of truth for:
 *   - Role definitions & hierarchy levels
 *   - Permission domains & actions
 *   - Static permission matrix (seeded into role_permissions table)
 *   - Runtime helpers used by middleware, TRPC, and UI gates
 *
 * Import this from BOTH server and client code.
 */

// ── Role Definitions ──────────────────────────────────────────────────────────
export const ROLES = [
	"super_admin", // New highest level role
	"admin",
	"manager",
	"auditor",
	"hr",
	"finance",
	"marketing",
	"warehouse_supervisor", // Consolidated role
	"putter",
	"picker",
	"packer", // Consolidated role
	"loader",
	"procurement",
	"driver",
	"sales_person",
	"customer",
] as const;

export type Role = (typeof ROLES)[number];

/**
 * Numeric hierarchy — lower number = more powerful.
 * A user can do everything their level and BELOW can do.
 * Levels adjusted for new hierarchy: super_admin (0) > admin (1) > manager (2)
 */
export const ROLE_LEVEL: Record<Role, number> = {
	super_admin: 0,
	admin: 1,
	manager: 2,
	auditor: 3,
	hr: 4,
	finance: 4,
	marketing: 5,
	warehouse_supervisor: 6,
	putter: 7,
	picker: 7,
	packer: 7,
	loader: 7,
	procurement: 8,
	driver: 9,
	sales_person: 10,
	// Customer self-service login. Bottom of the hierarchy.
	customer: 99,
};

// ── Role Dashboard Mapping ──────────────────────────────────────────────────
// Canonical mapping for automatic redirection after login (Requirement 4 & 5)
export const ROLE_DASHBOARD_MAP: Record<Role, string> = {
	super_admin: "/superadmin",
	admin: "/admin",
	manager: "/manager",
	auditor: "/auditor",
	hr: "/hr",
	finance: "/finance",
	marketing: "/marketing",
	warehouse_supervisor: "/dashboard/warehouse",
	putter: "/putter",
	picker: "/picker",
	packer: "/packer",
	loader: "/loader",
	procurement: "/procurement",
	driver: "/driver",
	sales_person: "/sales",
	customer: "/customer",
};

// ── Permission Domains ────────────────────────────────────────────────────────
export const DOMAINS = [
	"pos",
	"inventory",
	"purchases",
	"suppliers",
	"customers",
	"products",
	"staff", // Employee profile management (HR-related)
	"users", // URCAM: User account/credential/status management
	"roles", // URCAM: Role and permission management
	"reports",
	"accounting",
	"finance",
	"settings",
	"backups",
	"monitoring",
	"branches",
	"payroll",
	"marketing",
	"warehouse_ops", // Consolidated warehouse operations domain
	"notifications",
	"imports",
	"loyalty",
	// ── Auditor (internal control / verification) domains ──────────────────────
	"upc",
	"audit",
	"inventory_audit",
	"placement",
	"pricing_audit",
	"route_audit",
	"audit_tasks",
	// ── Attendance & workforce tracking ────────────────────────────────────────
	"attendance",
] as const;

export type Domain = (typeof DOMAINS)[number];
export type Action =
	| "read"
	| "write"
	| "delete"
	| "approve"
	| "lock"
	| "reset_password"
	| "session_revoke"
	| "change_role";

export type Permission = `${Domain}.${Action}`;

// ── Static Permission Matrix ──────────────────────────────────────────────────
// Each entry: [domain, action, minimum_role_required_to_have_this_permission]
// Because of inheritance, any role at or above the level also gets this permission.
type PermissionSeed = { domain: Domain; action: Action; minRole: Role };

export const PERMISSION_MATRIX: PermissionSeed[] = [
	// ── POS ──────────────────────────────────────────────────────────────────
	{ domain: "pos", action: "read", minRole: "sales_person" },
	{ domain: "pos", action: "write", minRole: "sales_person" },
	{ domain: "pos", action: "delete", minRole: "sales_person" },
	{ domain: "pos", action: "approve", minRole: "manager" },

	// ── Inventory ─────────────────────────────────────────────────────────────
	{ domain: "inventory", action: "read", minRole: "auditor" },
	{ domain: "inventory", action: "write", minRole: "putter" },
	{ domain: "inventory", action: "delete", minRole: "manager" },
	{ domain: "inventory", action: "approve", minRole: "manager" },

	// ── Purchases ─────────────────────────────────────────────────────────────
	{ domain: "purchases", action: "read", minRole: "auditor" },
	{ domain: "purchases", action: "write", minRole: "putter" },
	{ domain: "purchases", action: "delete", minRole: "manager" },
	{ domain: "purchases", action: "approve", minRole: "manager" },

	// ── Suppliers ─────────────────────────────────────────────────────────────
	{ domain: "suppliers", action: "read", minRole: "auditor" },
	{ domain: "suppliers", action: "write", minRole: "manager" },
	{ domain: "suppliers", action: "delete", minRole: "manager" },
	{ domain: "suppliers", action: "approve", minRole: "admin" },

	// ── Customers ─────────────────────────────────────────────────────────────
	{ domain: "customers", action: "read", minRole: "sales_person" },
	{ domain: "customers", action: "write", minRole: "sales_person" },
	{ domain: "customers", action: "delete", minRole: "manager" },
	{ domain: "customers", action: "approve", minRole: "manager" },

	// ── Products ──────────────────────────────────────────────────────────────
	{ domain: "products", action: "read", minRole: "sales_person" },
	{ domain: "products", action: "write", minRole: "manager" },
	{ domain: "products", action: "delete", minRole: "manager" },
	{ domain: "products", action: "approve", minRole: "admin" },

	// ── Users (URCAM: Account/Credential/Status Management) ─────────────────────
	{ domain: "users", action: "read", minRole: "manager" }, // View user list
	{ domain: "users", action: "write", minRole: "admin" }, // Create/Edit users
	{ domain: "users", action: "delete", minRole: "super_admin" }, // Only Super Admin can fully delete an account
	{ domain: "users", action: "lock", minRole: "admin" }, // Lock/Unlock user accounts (status change)
	{ domain: "users", action: "reset_password", minRole: "admin" }, // Reset passwords
	{ domain: "users", action: "session_revoke", minRole: "admin" }, // Revoke all sessions
	{ domain: "users", action: "change_role", minRole: "super_admin" }, // Critical: Only Super Admin can change roles

	// ── Roles (URCAM: Role/Permission Management) ───────────────────────────────
	{ domain: "roles", action: "read", minRole: "manager" }, // View roles/permissions
	{ domain: "roles", action: "write", minRole: "super_admin" }, // Create/Edit role definitions (permissions)
	{ domain: "roles", action: "delete", minRole: "super_admin" }, // Delete roles

	// ── Staff (Employee Profile Management - HR related) ────────────────────────
	{ domain: "staff", action: "read", minRole: "manager" },
	{ domain: "staff", action: "write", minRole: "manager" },
	{ domain: "staff", action: "delete", minRole: "admin" },
	{ domain: "staff", action: "approve", minRole: "admin" },

	// ── Reports ───────────────────────────────────────────────────────────────
	{ domain: "reports", action: "read", minRole: "auditor" },
	{ domain: "reports", action: "write", minRole: "manager" },
	{ domain: "reports", action: "delete", minRole: "admin" },
	{ domain: "reports", action: "approve", minRole: "admin" },

	// ── Accounting ────────────────────────────────────────────────────────────
	{ domain: "accounting", action: "read", minRole: "auditor" },
	{ domain: "accounting", action: "write", minRole: "manager" },
	{ domain: "accounting", action: "delete", minRole: "admin" },
	{ domain: "accounting", action: "approve", minRole: "admin" },

	// ── Finance ───────────────────────────────────────────────────────────────
	// Payments, bank accounts, transfers, petty cash, reimbursement payouts.
	{ domain: "finance", action: "read", minRole: "auditor" },
	{ domain: "finance", action: "write", minRole: "manager" },
	{ domain: "finance", action: "delete", minRole: "admin" },
	{ domain: "finance", action: "approve", minRole: "manager" },

	// ── Settings ──────────────────────────────────────────────────────────────
	{ domain: "settings", action: "read", minRole: "manager" },
	{ domain: "settings", action: "write", minRole: "admin" },
	{ domain: "settings", action: "delete", minRole: "admin" },
	{ domain: "settings", action: "approve", minRole: "admin" },

	// ── Backups ───────────────────────────────────────────────────────────────
	{ domain: "backups", action: "read", minRole: "admin" },
	{ domain: "backups", action: "write", minRole: "admin" },
	{ domain: "backups", action: "delete", minRole: "admin" },
	{ domain: "backups", action: "approve", minRole: "admin" },

	// ── Monitoring ────────────────────────────────────────────────────────────
	{ domain: "monitoring", action: "read", minRole: "auditor" },
	{ domain: "monitoring", action: "write", minRole: "admin" },
	{ domain: "monitoring", action: "delete", minRole: "admin" },
	{ domain: "monitoring", action: "approve", minRole: "admin" },

	// ── Branches ──────────────────────────────────────────────────────────────
	{ domain: "branches", action: "read", minRole: "manager" },
	{ domain: "branches", action: "write", minRole: "admin" },
	{ domain: "branches", action: "delete", minRole: "admin" },
	{ domain: "branches", action: "approve", minRole: "admin" },

	// ── Payroll ───────────────────────────────────────────────────────────────
	{ domain: "payroll", action: "read", minRole: "manager" },
	{ domain: "payroll", action: "write", minRole: "manager" },
	{ domain: "payroll", action: "delete", minRole: "admin" },
	{ domain: "payroll", action: "approve", minRole: "admin" },

	// ── Marketing ─────────────────────────────────────────────────────────────
	{ domain: "marketing", action: "read", minRole: "auditor" },
	{ domain: "marketing", action: "write", minRole: "manager" },
	{ domain: "marketing", action: "delete", minRole: "manager" },
	{ domain: "marketing", action: "approve", minRole: "admin" },

	// ── Warehouse Operations (Picking, Packing, Putaway, Dispatch) ──────────────
	{ domain: "warehouse_ops", action: "read", minRole: "picker" },
	{ domain: "warehouse_ops", action: "write", minRole: "putter" }, // Putters/Pickers need to write stock/task status
	{ domain: "warehouse_ops", action: "delete", minRole: "manager" },
	{ domain: "warehouse_ops", action: "approve", minRole: "manager" }, // Approving inventory adjustments/transfers

	// ── Notifications ─────────────────────────────────────────────────────────
	{ domain: "notifications", action: "read", minRole: "sales_person" },
	{ domain: "notifications", action: "write", minRole: "manager" },
	{ domain: "notifications", action: "delete", minRole: "admin" },
	{ domain: "notifications", action: "approve", minRole: "admin" },

	// ── Imports ───────────────────────────────────────────────────────────────
	{ domain: "imports", action: "read", minRole: "manager" },
	{ domain: "imports", action: "write", minRole: "manager" },
	{ domain: "imports", action: "delete", minRole: "admin" },
	{ domain: "imports", action: "approve", minRole: "admin" },

	// ── Loyalty ───────────────────────────────────────────────────────────────
	{ domain: "loyalty", action: "read", minRole: "sales_person" },
	{ domain: "loyalty", action: "write", minRole: "sales_person" },
	{ domain: "loyalty", action: "delete", minRole: "manager" },
	{ domain: "loyalty", action: "approve", minRole: "manager" },

	// ══ Auditor domains ═════════════════════════════════════════════════════
	// Granted to auditor and above (admin/manager inherit). Roles below auditor
	// (hr, putter, picker, …) get NONE of these. Actions map granular verbs:
	//   write = create/generate/assign/flag ; approve = verify/resolve.
	// Note: auditor is deliberately NOT given products.write/accounting.write —
	// pricing and financial records stay with manager/admin.

	// Inventory inspection / cycle count / discrepancy handling (Warehouse & Auditor teams)
	{ domain: "inventory_audit", action: "read", minRole: "loader" },
	{ domain: "inventory_audit", action: "write", minRole: "loader" },
	{ domain: "inventory_audit", action: "approve", minRole: "warehouse_supervisor" },

	// Audit findings + corrective actions
	{ domain: "audit", action: "read", minRole: "auditor" },
	{ domain: "audit", action: "write", minRole: "auditor" },
	{ domain: "audit", action: "approve", minRole: "auditor" },

	// UPC verification / generation / task assignment (Warehouse Manager / Supervisor & Field Staff)
	{ domain: "upc", action: "read", minRole: "picker" },
	{ domain: "upc", action: "write", minRole: "warehouse_supervisor" },
	{ domain: "upc", action: "approve", minRole: "warehouse_supervisor" },

	// Stock placement verification
	{ domain: "placement", action: "read", minRole: "auditor" },
	{ domain: "placement", action: "write", minRole: "auditor" },
	{ domain: "placement", action: "approve", minRole: "auditor" },

	// Price-change review (flag only — never edits the price record)
	{ domain: "pricing_audit", action: "read", minRole: "auditor" },
	{ domain: "pricing_audit", action: "write", minRole: "auditor" },

	// Route execution audit
	{ domain: "route_audit", action: "read", minRole: "auditor" },
	{ domain: "route_audit", action: "write", minRole: "auditor" },

	// Auditor task feed
	{ domain: "audit_tasks", action: "read", minRole: "auditor" },
	{ domain: "audit_tasks", action: "write", minRole: "auditor" },

	// ══ Attendance & workforce tracking ═════════════════════════════════════
	// Self-service check-in/out/break is available to EVERY staff role
	// (sales_person is the lowest staff level; customer is excluded by design).
	// Row-level scoping ("own record only") is enforced in the procedures, not
	// here — the matrix only grants the capability.
	{ domain: "attendance", action: "read", minRole: "sales_person" },
	{ domain: "attendance", action: "write", minRole: "sales_person" },
	// Verification, manual correction, device approval, geofence & settings
	// config — Warehouse supervisor, HR, Manager and above (warehouse_supervisor, hr, auditor, manager, admin via inheritance).
	{ domain: "attendance", action: "approve", minRole: "warehouse_supervisor" },
	{ domain: "attendance", action: "delete", minRole: "admin" },
];

// ── Runtime Helpers ───────────────────────────────────────────────────────────

export function normalizeRole(r: string): Role {
	if (!r) return "customer" as Role;
	const lower = r.trim().replace(/_/g, " ").toLowerCase();
	if (lower === "superadmin" || lower === "super admin")
		return "super_admin" as Role;
	if (
		lower === "salesperson" ||
		lower === "sales person" ||
		lower === "sales" ||
		lower === "cashier" ||
		lower === "billing" ||
		lower === "biller"
	)
		return "sales_person" as Role;
	if (
		lower === "delivery boy" ||
		lower === "deliveryboy" ||
		lower === "delivery" ||
		lower === "delivery agent" ||
		lower === "delivery person" ||
		lower === "driver"
	)
		return "driver" as Role;
	if (lower === "delivery manager" || lower === "deliverymanager")
		return "manager" as Role;
	if (
		lower === "warehouse supervisor" ||
		lower === "warehousesupervisor" ||
		lower === "warehouse manager" ||
		lower === "warehouse operations" ||
		lower === "warehouse ops" ||
		lower === "warehouse"
	)
		return "warehouse_supervisor" as Role;
	if (lower === "accounts" || lower === "accountant") return "finance" as Role;
	if (lower === "purchases" || lower === "purchase" || lower === "purchasing")
		return "procurement" as Role;
	if (
		lower === "dispatch" ||
		lower === "dispatcher" ||
		lower === "packing dispatch" ||
		lower === "packing and dispatch"
	)
		return "packer" as Role;
	if (lower === "staff" || lower === "employee") return "putter" as Role;

	const snake = lower.replace(/\s+/g, "_") as Role;
	if (snake in ROLE_LEVEL) {
		return snake;
	}
	return lower as Role;
}

/**
 * Returns all permissions (domain.action strings) that a role inherits.
 * Uses numeric hierarchy: role with level <= seed.minRole.level gets the permission.
 */
export function getPermissionsForRole(role: Role): Permission[] {
	const level = ROLE_LEVEL[normalizeRole(role)];
	if (level === undefined) return [];
	return PERMISSION_MATRIX.filter(
		(seed) => level <= ROLE_LEVEL[seed.minRole],
	).map((seed) => `${seed.domain}.${seed.action}` as Permission);
}

/**
 * Returns true if the given role has a specific domain.action permission.
 */
export function roleHasPermission(
	role: Role,
	domain: Domain,
	action: Action,
): boolean {
	const seed = PERMISSION_MATRIX.find(
		(s) => s.domain === domain && s.action === action,
	);
	if (!seed) return false;
	const level = ROLE_LEVEL[normalizeRole(role)];
	if (level === undefined) return false;
	return level <= ROLE_LEVEL[seed.minRole];
}

/**
 * Returns true if roleA is at least as powerful as roleB.
 * e.g. isAtLeastRole("manager", "auditor") → true
 */
export function isAtLeastRole(userRole: Role, requiredRole: Role): boolean {
	const uLevel = ROLE_LEVEL[normalizeRole(userRole)];
	const rLevel = ROLE_LEVEL[normalizeRole(requiredRole)];
	if (uLevel === undefined || rLevel === undefined) return false;
	return uLevel <= rLevel;
}

/**
 * Parse a permission string "domain.action" into typed parts.
 */
export function parsePermission(
	p: string,
): { domain: Domain; action: Action } | null {
	const [domain, action] = p.split(".");
	if (
		DOMAINS.includes(domain as Domain) &&
		action &&
		["read", "write", "delete", "approve"].includes(action)
	) {
		return { domain: domain as Domain, action: action as Action };
	}
	return null;
}

/**
 * Generates the full seed rows for the role_permissions table.
 * Call this during DB seed / migration.
 */
export function generateRolePermissionSeeds(): Array<{
	role_name: string;
	domain: string;
	action: string;
}> {
	const rows: Array<{ role_name: string; domain: string; action: string }> = [];
	for (const role of ROLES) {
		const perms = getPermissionsForRole(role);
		for (const perm of perms) {
			const parsed = parsePermission(perm);
			if (parsed) {
				rows.push({
					role_name: role,
					domain: parsed.domain,
					action: parsed.action,
				});
			}
		}
	}
	return rows;
}

// ── Route Permission Map ──────────────────────────────────────────────────────
// Maps URL path prefixes to the minimum role allowed (legacy).
export const ROUTE_ROLE_MAP: Array<{ path: string; minRole: Role }> = [
	// Shared Routes
	{ path: "/settings", minRole: "sales_person" },
	{ path: "/profile", minRole: "sales_person" },
	{ path: "/notifications", minRole: "sales_person" },
	{ path: "/attendance", minRole: "sales_person" },
	{ path: "/sync", minRole: "sales_person" },

	// Role Dashboards
	{ path: "/superadmin", minRole: "super_admin" },
	{ path: "/admin/companies", minRole: "super_admin" },
	{ path: "/admin", minRole: "admin" },
	{ path: "/manager", minRole: "manager" },
	{ path: "/executive", minRole: "manager" },
	{ path: "/route-manager", minRole: "manager" },
	{ path: "/auditor", minRole: "auditor" },
	{ path: "/hr", minRole: "hr" },
	{ path: "/finance", minRole: "finance" },
	{ path: "/marketing", minRole: "marketing" },
	{ path: "/warehouse", minRole: "warehouse_supervisor" },
	{ path: "/dashboard/warehouse", minRole: "warehouse_supervisor" },
	{ path: "/putter", minRole: "putter" },
	{ path: "/picker", minRole: "picker" },
	{ path: "/packer", minRole: "packer" },
	{ path: "/packing-dispatch", minRole: "packer" },
	{ path: "/checker", minRole: "packer" },
	{ path: "/loader", minRole: "loader" },
	{ path: "/procurement", minRole: "procurement" },
	{ path: "/dashboard/procurement", minRole: "procurement" },
	{ path: "/driver", minRole: "driver" },
	{ path: "/delivery", minRole: "driver" },
	{ path: "/sales", minRole: "sales_person" },
	{ path: "/pos", minRole: "sales_person" },
	{ path: "/biller", minRole: "sales_person" },
	{ path: "/customer", minRole: "customer" },
];

/**
 * Enterprise Strict RBAC Dashboard Route Access Matrix
 * Each route prefix specifies the EXACT list of roles authorized to access it.
 * Cross-dashboard leakage between independent operational departments (e.g. Finance -> HR, Warehouse, Picker)
 * is strictly forbidden.
 */
export const DASHBOARD_ROUTE_PERMISSIONS: Array<{
	path: string;
	allowedRoles: Role[];
}> = [
	// Super Admin exclusive
	{ path: "/superadmin", allowedRoles: ["super_admin"] },
	{ path: "/admin/companies", allowedRoles: ["super_admin"] },

	// Admin management
	{ path: "/admin", allowedRoles: ["super_admin", "admin"] },

	// Operations Management
	{ path: "/manager", allowedRoles: ["super_admin", "admin", "manager"] },
	{ path: "/dispatch", allowedRoles: ["super_admin", "admin", "manager"] },
	{ path: "/executive", allowedRoles: ["super_admin", "admin", "manager"] },
	{ path: "/route-manager", allowedRoles: ["super_admin", "admin", "manager"] },
	{
		path: "/staff",
		allowedRoles: [
			"super_admin",
			"admin",
			"manager",
			"hr",
			"sales_person",
			"sales",
			"warehouse_supervisor",
			"driver",
			"picker",
			"packer",
			"loader",
			"putter",
			"procurement",
			"auditor",
			"finance",
			"marketing",
		],
	},

	// Auditor
	{ path: "/auditor", allowedRoles: ["super_admin", "admin", "auditor"] },

	// Human Resources
	{ path: "/hr", allowedRoles: ["super_admin", "admin", "hr"] },

	// Finance & Accounts
	{ path: "/finance", allowedRoles: ["super_admin", "admin", "finance"] },

	// Marketing
	{ path: "/marketing", allowedRoles: ["super_admin", "admin", "marketing"] },

	// Warehouse Operations
	{
		path: "/warehouse",
		allowedRoles: [
			"super_admin",
			"admin",
			"manager",
			"warehouse_supervisor",
		],
	},
	{
		path: "/dashboard/warehouse",
		allowedRoles: [
			"super_admin",
			"admin",
			"manager",
			"warehouse_supervisor",
		],
	},

	// Inventory & Products
	{
		path: "/inventory",
		allowedRoles: [
			"super_admin",
			"admin",
			"manager",
			"warehouse_supervisor",
			"auditor",
			"procurement",
		],
	},
	{
		path: "/products-management",
		allowedRoles: [
			"super_admin",
			"admin",
			"manager",
			"warehouse_supervisor",
			"procurement",
			"sales_person",
		],
	},

	// Procurement & Purchases
	{
		path: "/procurement",
		allowedRoles: ["super_admin", "admin", "manager", "procurement"],
	},
	{
		path: "/dashboard/procurement",
		allowedRoles: ["super_admin", "admin", "manager", "procurement"],
	},
	{
		path: "/purchases",
		allowedRoles: [
			"super_admin",
			"admin",
			"manager",
			"procurement",
			"warehouse_supervisor",
		],
	},
	{
		path: "/supplier",
		allowedRoles: ["super_admin", "admin", "manager", "procurement"],
	},

	// Warehouse Floor Roles (Dedicated operational dashboards)
	{
		path: "/picker",
		allowedRoles: [
			"super_admin",
			"admin",
			"manager",
			"warehouse_supervisor",
			"picker",
		],
	},
	{
		path: "/packer",
		allowedRoles: [
			"super_admin",
			"admin",
			"manager",
			"warehouse_supervisor",
			"packer",
		],
	},
	{
		path: "/packing-dispatch",
		allowedRoles: [
			"super_admin",
			"admin",
			"manager",
			"warehouse_supervisor",
			"packer",
		],
	},
	{
		path: "/checker",
		allowedRoles: [
			"super_admin",
			"admin",
			"manager",
			"warehouse_supervisor",
			"packer",
		],
	},
	{
		path: "/loader",
		allowedRoles: [
			"super_admin",
			"admin",
			"manager",
			"warehouse_supervisor",
			"loader",
		],
	},
	{
		path: "/putter",
		allowedRoles: [
			"super_admin",
			"admin",
			"manager",
			"warehouse_supervisor",
			"putter",
		],
	},

	// Logistics & Driver
	{
		path: "/driver",
		allowedRoles: ["super_admin", "admin", "manager", "driver"],
	},
	{
		path: "/delivery",
		allowedRoles: ["super_admin", "admin", "manager", "driver"],
	},

	// Sales & Billing
	{
		path: "/sales",
		allowedRoles: ["super_admin", "admin", "manager", "sales_person"],
	},
	{
		path: "/pos",
		allowedRoles: ["super_admin", "admin", "manager", "sales_person"],
	},
	{
		path: "/biller",
		allowedRoles: ["super_admin", "admin", "manager", "sales_person"],
	},

	// Customer Self-Service Portal
	{ path: "/customer", allowedRoles: ["super_admin", "admin", "customer"] },

	// Shared Staff Routes (All internal staff roles allowed; customer restricted)
	{
		path: "/attendance",
		allowedRoles: [
			"super_admin",
			"admin",
			"manager",
			"auditor",
			"hr",
			"finance",
			"marketing",
			"warehouse_supervisor",
			"putter",
			"picker",
			"packer",
			"loader",
			"procurement",
			"driver",
			"sales_person",
		],
	},
	{
		path: "/notifications",
		allowedRoles: [
			"super_admin",
			"admin",
			"manager",
			"auditor",
			"hr",
			"finance",
			"marketing",
			"warehouse_supervisor",
			"putter",
			"picker",
			"packer",
			"loader",
			"procurement",
			"driver",
			"sales_person",
		],
	},
	{
		path: "/settings",
		allowedRoles: [
			"super_admin",
			"admin",
			"manager",
			"auditor",
			"hr",
			"finance",
			"marketing",
			"warehouse_supervisor",
			"putter",
			"picker",
			"packer",
			"loader",
			"procurement",
			"driver",
			"sales_person",
		],
	},
	{
		path: "/sync",
		allowedRoles: [
			"super_admin",
			"admin",
			"manager",
			"auditor",
			"hr",
			"finance",
			"marketing",
			"warehouse_supervisor",
			"putter",
			"picker",
			"packer",
			"loader",
			"procurement",
			"driver",
			"sales_person",
		],
	},
];

/**
 * Evaluates whether a given user role is authorized to access a specific route pathname.
 * Handles exact matches, sub-routes (e.g. /hr/employees matches /hr),
 * hierarchical priority (longest matching path first), and role normalization.
 */
export function isRouteAllowedForRole(role: string, pathname: string): boolean {
	const normRole = normalizeRole(role);
	if (normRole === "super_admin") return true;

	// Sort rules by path length descending so more specific paths match first (e.g. /admin/companies before /admin)
	const sortedRules = [...DASHBOARD_ROUTE_PERMISSIONS].sort(
		(a, b) => b.path.length - a.path.length,
	);

	const matchedRule = sortedRules.find((r) =>
		pathname === r.path || pathname.startsWith(r.path + "/"),
	);

	// If the route has no dashboard restriction (public, /profile, error pages), allow access
	if (!matchedRule) {
		return true;
	}

	return matchedRule.allowedRoles.includes(normRole);
}

