import { relations, sql } from "drizzle-orm";
import {
	boolean,
	customType,
	date,
	decimal,
	index,
	integer,
	jsonb,
	pgTable,
	serial,
	text,
	timestamp,
	uniqueIndex,
	varchar,
} from "drizzle-orm/pg-core";

import {
	account,
	accountRelations,
	securityAuditLog,
	securityAuditLogRelations,
	session,
	sessionRelations,
	staff,
	user,
	verification,
} from "./auth-schema";

export {
	account,
	accountRelations,
	securityAuditLog,
	securityAuditLogRelations,
	session,
	sessionRelations,
	staff,
	user,
	verification,
};

// Custom bytea type for PGLite compatibility
export const bytea = customType<{ data: Buffer; driverData: Buffer }>({
	dataType() {
		return "bytea";
	},
});

// ── Products ────────────────────────────────────────────────────────────────
export const products = pgTable(
	"products",
	{
		id: serial("id").primaryKey(),
		name: varchar("name", { length: 255 }).notNull(),
		description: text("description"),

		// Pricing logic
		base_procurement_price: decimal("base_procurement_price", {
			precision: 10,
			scale: 2,
		}).default("0"),
		base_selling_price: decimal("base_selling_price", {
			precision: 10,
			scale: 2,
		}).default("0"),
		price: decimal("price", { precision: 10, scale: 2 }).notNull(), // Legacy price column

		user_uid: varchar("user_uid", { length: 255 }).notNull(),
		category: varchar("category", { length: 50 }),
		hsn: varchar("hsn", { length: 8 }),
		taxable: boolean("taxable").default(true),
		barcode: varchar("barcode", { length: 255 }),
		sku: varchar("sku", { length: 255 }),
		unit: varchar("unit", { length: 50 }),

		// Variants & Family
		product_family: varchar("product_family", { length: 255 }),
		variant_name: varchar("variant_name", { length: 255 }),

		// Grouping and Types
		is_pack: boolean("is_pack").default(false),
		loose_product_id: integer("loose_product_id"),
		units_per_pack: integer("units_per_pack"),
		is_weighted: boolean("is_weighted").default(false),
		is_reward_item: boolean("is_reward_item").default(false),

		// Visibility & Access Control
		visibility_level: varchar("visibility_level", { length: 50 }).default(
			"global",
		), // e.g., 'global', 'admin_only', 'warehouse_only', 'sales_exec'
		is_hidden: boolean("is_hidden").default(false),

		// Product Image
		image_url: text("image_url"),
		image_storage_path: text("image_storage_path"),
		image_updated_at: timestamp("image_updated_at"),
		image_updated_by: varchar("image_updated_by", { length: 255 }),

		created_at: timestamp("created_at").defaultNow(),
		updated_at: timestamp("updated_at")
			.defaultNow()
			.$onUpdateFn(() => new Date()),
		deleted_at: timestamp("deleted_at"),
		is_deleted: boolean("is_deleted").default(false),
	},
	(table) => ({
		barcodeIdx: index("idx_products_barcode").on(table.barcode),
		categoryIdx: index("idx_products_category").on(table.category),
		familyIdx: index("idx_products_family").on(table.product_family),
	}),
);

export const import_history = pgTable("import_history", {
	id: serial("id").primaryKey(),
	filename: varchar("filename", { length: 255 }).notNull(),
	imported_by: varchar("imported_by", { length: 255 }).notNull(),
	success_count: integer("success_count").default(0),
	error_count: integer("error_count").default(0),
	raw_data: jsonb("raw_data"),
	created_at: timestamp("created_at").defaultNow(),
});

// ── Customers ───────────────────────────────────────────────────────────────
export const customers = pgTable("customers", {
	branch_id: integer("branch_id").references(() => branches.id),
	id: serial("id").primaryKey(),
	customer_code: varchar("customer_code", { length: 50 }).unique(),
	name: varchar("name", { length: 255 }).notNull(),
	email: varchar("email", { length: 255 }).unique(),
	phone: varchar("phone", { length: 100 }),
	address: text("address"),
	latitude: varchar("latitude", { length: 50 }),
	longitude: varchar("longitude", { length: 50 }),
	user_uid: varchar("user_uid", { length: 255 }).notNull(),
	status: varchar("status", { length: 20 }).default("active"),
	gst_number: varchar("gst_number", { length: 15 }),
	pan_number: varchar("pan_number", { length: 10 }),
	credit_limit: decimal("credit_limit", { precision: 10, scale: 2 }).default(
		"0",
	),
	credit_used: decimal("credit_used", { precision: 10, scale: 2 }).default("0"),
	credit_hold: boolean("credit_hold").default(false),
	store_credit: decimal("store_credit", { precision: 10, scale: 2 }).default(
		"0",
	),
	payment_terms: integer("payment_terms").default(30),
	customer_type: varchar("customer_type", { length: 20 }).default("retail"),
	loyalty_tier: varchar("loyalty_tier", { length: 20 }).default("bronze"),
	loyalty_points: integer("loyalty_points").default(0),
	tier_override: boolean("tier_override").default(false),
	total_spent: decimal("total_spent", { precision: 12, scale: 2 }).default("0"),
	lifetime_value: decimal("lifetime_value", {
		precision: 12,
		scale: 2,
	}).default("0"),
	marketing_opt_in: boolean("marketing_opt_in").default(true),
	created_at: timestamp("created_at").defaultNow(),
	updated_at: timestamp("updated_at")
		.defaultNow()
		.$onUpdateFn(() => new Date()),
	deleted_at: timestamp("deleted_at"),
	is_deleted: boolean("is_deleted").default(false),
});

// ── Orders ──────────────────────────────────────────────────────────────────
export const orders = pgTable(
	"orders",
	{
		branch_id: integer("branch_id").references(() => branches.id),
		id: serial("id").primaryKey(),
		customer_id: integer("customer_id").references(() => customers.id),
		total_amount: decimal("total_amount", {
			precision: 10,
			scale: 2,
		}).notNull(),
		cgst_amount: decimal("cgst_amount", { precision: 10, scale: 2 }).default(
			"0",
		),
		sgst_amount: decimal("sgst_amount", { precision: 10, scale: 2 }).default(
			"0",
		),
		igst_amount: decimal("igst_amount", { precision: 10, scale: 2 }).default(
			"0",
		),
		discount_amount: decimal("discount_amount", {
			precision: 10,
			scale: 2,
		}).default("0"),
		discount_reason: text("discount_reason"),
		other_charges: decimal("other_charges", {
			precision: 10,
			scale: 2,
		}).default("0"),
		other_charges_reason: text("other_charges_reason"),
		coupon_id: integer("coupon_id"), // Will reference coupons.id but adding soft reference to avoid circular deps if needed
		is_offline_sync: boolean("is_offline_sync").default(false),
		user_uid: varchar("user_uid", { length: 255 }).notNull(),
		status: varchar("status", { length: 20 }).default("pending"), // pending, completed, suspended, cancelled
		payment_method_id: integer("payment_method_id").references(
			() => paymentMethods.id,
		),
		e_way_bill_no: varchar("e_way_bill_no", { length: 50 }),
		gst_breakdown: jsonb("gst_breakdown"),
		signature_url: varchar("signature_url", { length: 255 }),
		photo_url: varchar("photo_url", { length: 255 }),
		delivery_time: timestamp("delivery_time"),
		locked: boolean("locked").default(false),
		original_items: jsonb("original_items"),
		driver_collected_amount: decimal("driver_collected_amount", {
			precision: 10,
			scale: 2,
		}),
		finance_verified_amount: decimal("finance_verified_amount", {
			precision: 10,
			scale: 2,
		}),
		finance_status: varchar("finance_status", { length: 50 }).default(
			"pending_collection",
		),
		driver_id: integer("driver_id").references(() => staff.id),
		driver_collected_at: timestamp("driver_collected_at"),
		finance_verified_by: integer("finance_verified_by").references(
			() => staff.id,
		),
		finance_verified_at: timestamp("finance_verified_at"),
		finance_notes: text("finance_notes"),
		previous_balance_adjustment: decimal("previous_balance_adjustment", {
			precision: 12,
			scale: 2,
		}).default("0"),
		adjustment_details: jsonb("adjustment_details"),
		idempotency_key: varchar("idempotency_key", { length: 128 }),
		created_at: timestamp("created_at").defaultNow(),
	},
	(table) => ({
		createdAtIdx: index("idx_orders_created_at").on(table.created_at),
		customerIdIdx: index("idx_orders_customer_id").on(table.customer_id),
		branchIdIdx: index("idx_orders_branch_id").on(table.branch_id),
		statusIdx: index("idx_orders_status").on(table.status),
		branchStatusIdx: index("idx_orders_branch_status").on(
			table.branch_id,
			table.status,
		),
		branchCreatedAtIdx: index("idx_orders_branch_created_at").on(
			table.branch_id,
			table.created_at,
		),
		paymentMethodIdIdx: index("idx_orders_payment_method_id").on(
			table.payment_method_id,
		),
		userUidIdx: index("idx_orders_user_uid").on(table.user_uid),
		customerCreatedAtIdx: index("idx_orders_customer_created_at").on(
			table.customer_id,
			table.created_at,
		),
		statusCreatedAtIdx: index("idx_orders_status_created_at").on(
			table.status,
			table.created_at,
		),
		idempotencyKeyIdx: uniqueIndex("uniq_orders_idempotency_key")
			.on(table.idempotency_key)
			.where(sql`${table.idempotency_key} IS NOT NULL`),
	}),
);

// ── Order Items ─────────────────────────────────────────────────────────────
export const orderItems = pgTable(
	"order_items",
	{
		id: serial("id").primaryKey(),
		order_id: integer("order_id").references(() => orders.id),
		product_id: integer("product_id").references(() => products.id),
		quantity: decimal("quantity", { precision: 10, scale: 3 })
			.$type<number | string>()
			.notNull(),
		original_quantity: decimal("original_quantity", { precision: 10, scale: 3 })
			.$type<number | string>(),
		picked_quantity: decimal("picked_quantity", { precision: 10, scale: 3 })
			.$type<number | string>(),
		price: decimal("price", { precision: 10, scale: 2 }).notNull(),
		cgst_rate: decimal("cgst_rate", { precision: 5, scale: 2 }),
		sgst_rate: decimal("sgst_rate", { precision: 5, scale: 2 }),
		igst_rate: decimal("igst_rate", { precision: 5, scale: 2 }),
		cgst_amount: decimal("cgst_amount", { precision: 10, scale: 2 }).default(
			"0",
		),
		sgst_amount: decimal("sgst_amount", { precision: 10, scale: 2 }).default(
			"0",
		),
		igst_amount: decimal("igst_amount", { precision: 10, scale: 2 }).default(
			"0",
		),
		created_at: timestamp("created_at").defaultNow(),
	},
	(table) => ({
		orderIdIdx: index("idx_order_items_order_id").on(table.order_id),
		productIdIdx: index("idx_order_items_product_id").on(table.product_id),
	}),
);

// ── Payment Methods ─────────────────────────────────────────────────────────
export const paymentMethods = pgTable("payment_methods", {
	id: serial("id").primaryKey(),
	name: varchar("name", { length: 50 }).notNull().unique(),
	payment_type: varchar("payment_type", { length: 20 }).default("cash"),
	bank_name: varchar("bank_name", { length: 100 }),
	created_at: timestamp("created_at").defaultNow(),
});

// ── Transactions ────────────────────────────────────────────────────────────
export const transactions = pgTable(
	"transactions",
	{
		branch_id: integer("branch_id").references(() => branches.id),
		id: serial("id").primaryKey(),
		description: text("description"),
		order_id: integer("order_id").references(() => orders.id), // Legacy/specific reference
		payment_method_id: integer("payment_method_id").references(
			() => paymentMethods.id,
		),
		amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
		user_uid: varchar("user_uid", { length: 255 }).notNull(),
		type: varchar("type", { length: 20 }), // "in" or "out"
		category: varchar("category", { length: 100 }), // "sale", "expense", "purchase", "manual"
		status: varchar("status", { length: 20 }),
		reference_id: integer("reference_id"), // Polymorphic relation ID
		reference_type: varchar("reference_type", { length: 50 }), // 'order', 'expense', 'purchase', 'manual'
		original_amount: decimal("original_amount", { precision: 10, scale: 2 }),
		adjustment_amount: decimal("adjustment_amount", {
			precision: 10,
			scale: 2,
		}).default("0"),
		reconciliation_status: varchar("reconciliation_status", {
			length: 20,
		}).default("pending"),
		created_at: timestamp("created_at").defaultNow(),
	},
	(table) => ({
		createdAtIdx: index("idx_transactions_created_at").on(table.created_at),
		branchIdIdx: index("idx_transactions_branch_id").on(table.branch_id),
		orderIdIdx: index("idx_transactions_order_id").on(table.order_id),
		typeIdx: index("idx_transactions_type").on(table.type),
		categoryIdx: index("idx_transactions_category").on(table.category),
		statusIdx: index("idx_transactions_status").on(table.status),
	}),
);

// ── Relations ───────────────────────────────────────────────────────────────
export const ordersRelations = relations(orders, ({ one, many }) => ({
	customer: one(customers, {
		fields: [orders.customer_id],
		references: [customers.id],
	}),
	orderItems: many(orderItems),
	paymentMethod: one(paymentMethods, {
		fields: [orders.payment_method_id],
		references: [paymentMethods.id],
	}),
	coupon: one(coupons, {
		fields: [orders.coupon_id],
		references: [coupons.id],
	}),
	orderAudits: many(orderAudits),
	pickingExceptions: many(pickingExceptions),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
	order: one(orders, {
		fields: [orderItems.order_id],
		references: [orders.id],
	}),
	product: one(products, {
		fields: [orderItems.product_id],
		references: [products.id],
	}),
}));

export const transactionsRelations = relations(transactions, ({ one }) => ({
	order: one(orders, {
		fields: [transactions.order_id],
		references: [orders.id],
	}),
	paymentMethod: one(paymentMethods, {
		fields: [transactions.payment_method_id],
		references: [paymentMethods.id],
	}),
}));

export const customersRelations = relations(customers, ({ many }) => ({
	orders: many(orders),
	carts: many(carts),
}));

// ── Customer Shopping Carts (Persistent) ──────────────────────────────────
export const carts = pgTable(
	"carts",
	{
		id: serial("id").primaryKey(),
		customer_id: integer("customer_id")
			.references(() => customers.id)
			.notNull(),
		status: varchar("status", { length: 50 }).notNull().default("active"), // active, converted, abandoned
		created_at: timestamp("created_at").defaultNow(),
		updated_at: timestamp("updated_at")
			.defaultNow()
			.$onUpdateFn(() => new Date()),
	},
	(table) => ({
		customerIdIdx: index("idx_carts_customer_id").on(table.customer_id),
		statusIdx: index("idx_carts_status").on(table.status),
	}),
);

export const cartItems = pgTable(
	"cart_items",
	{
		id: serial("id").primaryKey(),
		cart_id: integer("cart_id")
			.references(() => carts.id, { onDelete: "cascade" })
			.notNull(),
		product_id: integer("product_id")
			.references(() => products.id)
			.notNull(),
		quantity: decimal("quantity", { precision: 10, scale: 3 })
			.$type<number | string>()
			.notNull(),
		created_at: timestamp("created_at").defaultNow(),
		updated_at: timestamp("updated_at")
			.defaultNow()
			.$onUpdateFn(() => new Date()),
	},
	(table) => ({
		cartIdIdx: index("idx_cart_items_cart_id").on(table.cart_id),
		productIdIdx: index("idx_cart_items_product_id").on(table.product_id),
		cartProductUnique: uniqueIndex("idx_cart_items_cart_product").on(
			table.cart_id,
			table.product_id,
		),
	}),
);

export const cartsRelations = relations(carts, ({ one, many }) => ({
	customer: one(customers, {
		fields: [carts.customer_id],
		references: [customers.id],
	}),
	items: many(cartItems),
}));

export const cartItemsRelations = relations(cartItems, ({ one }) => ({
	cart: one(carts, {
		fields: [cartItems.cart_id],
		references: [carts.id],
	}),
	product: one(products, {
		fields: [cartItems.product_id],
		references: [products.id],
	}),
}));

export const branchInventory = pgTable(
	"branch_inventory",
	{
		id: serial("id").primaryKey(),
		branch_id: integer("branch_id")
			.references(() => branches.id)
			.notNull(),
		product_id: integer("product_id")
			.references(() => products.id)
			.notNull(),
		in_stock: decimal("in_stock", { precision: 10, scale: 3 })
			.$type<number | string>()
			.notNull()
			.default("0"),
		reserved_stock: decimal("reserved_stock", { precision: 10, scale: 3 })
			.$type<number | string>()
			.notNull()
			.default("0"),
		reorder_level: integer("reorder_level").notNull().default(10),
		created_at: timestamp("created_at").defaultNow(),
	},
	(table) => ({
		branchProductIdx: index("idx_branch_inv_branch_product").on(
			table.branch_id,
			table.product_id,
		),
	}),
);

export const branchInventoryRelations = relations(
	branchInventory,
	({ one }) => ({
		branch: one(branches, {
			fields: [branchInventory.branch_id],
			references: [branches.id],
		}),
		product: one(products, {
			fields: [branchInventory.product_id],
			references: [products.id],
		}),
	}),
);

export const productsRelations = relations(products, ({ many }) => ({
	orderItems: many(orderItems),
	productBatches: many(productBatches),
}));

export const paymentMethodsRelations = relations(
	paymentMethods,
	({ many }) => ({
		transactions: many(transactions),
		orders: many(orders),
	}),
);

// ── Suppliers ───────────────────────────────────────────────────────────────
export const suppliers = pgTable("suppliers", {
	id: serial("id").primaryKey(),
	supplier_code: varchar("supplier_code", { length: 50 }).unique(),
	name: varchar("name", { length: 255 }).notNull(),
	email: varchar("email", { length: 255 }),
	phone: varchar("phone", { length: 20 }),
	address: text("address"),
	gst_number: varchar("gst_number", { length: 15 }),
	pan_number: varchar("pan_number", { length: 10 }),
	outstanding_balance: decimal("outstanding_balance", {
		precision: 12,
		scale: 2,
	}).default("0"),
	supplier_category: varchar("supplier_category", { length: 20 }).default(
		"local",
	),
	created_at: timestamp("created_at").defaultNow(),
});

export const suppliersRelations = relations(suppliers, ({ many }) => ({
	purchases: many(purchases),
}));

export const staffRelations = relations(staff, ({ many, one }) => ({
	user: one(user),
	stockAdjustments: many(stockAdjustments),
	stockTransfers: many(stockTransfers),
	eWayBills: many(eWayBills),
}));

// ── Roles ─────────────────────────────────────────────────────────────────────
export const roles = pgTable("roles", {
	id: serial("id").primaryKey(),
	name: varchar("name", { length: 50 }).notNull().unique(),
	description: text("description"),
	// permissions JSON structure follows the Role Permissions Matrix (e.g. { "Billing": "POS Only", "Inventory": "Read", "Warehouse": false })
	permissions: jsonb("permissions").notNull().default({}),
	created_at: timestamp("created_at").defaultNow(),
});

export const rolesRelations = relations(roles, ({ many }) => ({
	userRoles: many(userRoles),
	rolePermissions: many(rolePermissions),
}));

// ── Permissions ───────────────────────────────────────────────────────────────
// Normalized table for module.resource.action permissions (Requirement 12)
export const permissions = pgTable("permissions", {
	id: serial("id").primaryKey(),
	// The unique permission string, e.g., 'users.read', 'inventory.adjust'
	slug: varchar("slug", { length: 100 }).notNull().unique(),
	description: text("description"),
	module: varchar("module", { length: 50 }).notNull(), // e.g., 'users', 'inventory'
	resource: varchar("resource", { length: 50 }).notNull(), // e.g., 'user', 'product'
	action: varchar("action", { length: 50 }).notNull(), // e.g., 'read', 'create'
	created_at: timestamp("created_at").defaultNow(),
});

export const permissionsRelations = relations(permissions, ({ many }) => ({
	rolePermissions: many(rolePermissions),
}));

// ── Role Permissions (Unified Table) ─────────────────────────────────────────────
// Granular domain × action grants per role name and/or normalized roles link
export const rolePermissions = pgTable(
	"role_permissions",
	{
		id: serial("id").primaryKey(),
		role_name: varchar("role_name", { length: 50 }),
		role_id: integer("role_id").references((): any => roles.id, {
			onDelete: "cascade",
		}),
		domain: varchar("domain", { length: 50 }),
		module: varchar("module", { length: 50 }),
		action: varchar("action", { length: 20 }).notNull(),
		is_allowed: boolean("is_allowed").default(false),
		permission_id: integer("permission_id").references(() => permissions.id, {
			onDelete: "cascade",
		}),
		created_at: timestamp("created_at").defaultNow(),
		updated_at: timestamp("updated_at")
			.defaultNow()
			.$onUpdate(() => new Date()),
	},
	(t) => ({
		unq: uniqueIndex("role_permission_unq").on(t.role_id, t.permission_id),
	}),
);

export const rolePermissionsRelations = relations(
	rolePermissions,
	({ one }) => ({
		role: one(roles, {
			fields: [rolePermissions.role_id],
			references: [roles.id],
		}),
		permission: one(permissions, {
			fields: [rolePermissions.permission_id],
			references: [permissions.id],
		}),
	}),
);

// ── User Roles ────────────────────────────────────────────────────────────────
// FIX: Changing user_id to reference the `user` table (text) instead of `staff` (integer)
// This links roles to the Auth Account, not just the employee record.
export const userRoles = pgTable("user_roles", {
	id: serial("id").primaryKey(),
	user_id: text("user_id") // CHANGED: from integer to text
		.references(() => user.id, { onDelete: "cascade" }) // CHANGED: from staff.id to user.id
		.notNull(),
	role_id: integer("role_id")
		.references(() => roles.id)
		.notNull(),
	assigned_at: timestamp("assigned_at").defaultNow(),
	created_at: timestamp("created_at").defaultNow(),
}, (table) => ({
	userIdIdx: index("idx_user_roles_user_id").on(table.user_id),
	roleIdIdx: index("idx_user_roles_role_id").on(table.role_id),
}));

export const userRolesRelations = relations(userRoles, ({ one }) => ({
	user: one(user, {
		// CHANGED: from staff to user
		fields: [userRoles.user_id],
		references: [user.id],
	}),
	role: one(roles, {
		fields: [userRoles.role_id],
		references: [roles.id],
	}),
}));

export const userRelations = relations(user, ({ many, one }) => ({
	sessions: many(session),
	accounts: many(account),
	staff: one(staff, {
		fields: [user.staff_id],
		references: [staff.id],
	}),
	auditLogsAsActor: many(securityAuditLog, {
		relationName: "actor_logs",
	}),
	auditLogsAsTarget: many(securityAuditLog, {
		relationName: "target_user_logs",
	}),
	userRoles: many(userRoles),
}));

// ── Stock Adjustments ─────────────────────────────────────────────────────────
export const stockAdjustments = pgTable("stock_adjustments", {
	id: serial("id").primaryKey(),
	product_id: integer("product_id")
		.references(() => products.id)
		.notNull(),
	quantity: decimal("quantity", { precision: 10, scale: 3 })
		.$type<number | string>()
		.notNull(),
	reason: text("reason"),
	adjustment_type: varchar("adjustment_type", { length: 20 }).notNull(),
	reference_document: varchar("reference_document", { length: 255 }),
	created_by: integer("created_by").references(() => staff.id),
	created_at: timestamp("created_at").defaultNow(),
});

export const stockAdjustmentsRelations = relations(
	stockAdjustments,
	({ one }) => ({
		product: one(products, {
			fields: [stockAdjustments.product_id],
			references: [products.id],
		}),
		createdBy: one(staff, {
			fields: [stockAdjustments.created_by],
			references: [staff.id],
		}),
	}),
);

// ── Branches ────────────────────────────────────────────────────────────────
export const branches = pgTable("branches", {
	id: serial("id").primaryKey(),
	name: varchar("name", { length: 100 }).notNull(),
	code: varchar("code", { length: 20 }).unique(),
	address: text("address"),
	phone: varchar("phone", { length: 20 }),
	email: varchar("email", { length: 255 }),
	manager_id: integer("manager_id").references((): any => staff.id),
	is_headquarters: boolean("is_headquarters").default(false),
	created_at: timestamp("created_at").defaultNow(),
});

export const branchesRelations = relations(branches, ({ many }) => ({
	stockTransfersFrom: many(stockTransfers),
	stockTransfersTo: many(stockTransfers),
}));

// ── Stock Transfers ───────────────────────────────────────────────────────────
export const stockTransfers = pgTable("stock_transfers", {
	id: serial("id").primaryKey(),
	from_branch_id: integer("from_branch_id")
		.references(() => branches.id)
		.notNull(),
	to_branch_id: integer("to_branch_id")
		.references(() => branches.id)
		.notNull(),
	product_id: integer("product_id")
		.references(() => products.id)
		.notNull(),
	quantity: decimal("quantity", { precision: 10, scale: 3 })
		.$type<number | string>()
		.notNull(),
	status: varchar("status", { length: 20 }).default("pending"),
	created_at: timestamp("created_at").defaultNow(),
});

export const stockTransfersRelations = relations(stockTransfers, ({ one }) => ({
	fromBranch: one(branches, {
		fields: [stockTransfers.from_branch_id],
		references: [branches.id],
	}),
	toBranch: one(branches, {
		fields: [stockTransfers.to_branch_id],
		references: [branches.id],
	}),
	product: one(products, {
		fields: [stockTransfers.product_id],
		references: [products.id],
	}),
}));

// ── Tax Rates ─────────────────────────────────────────────────────────────────
export const taxRates = pgTable("tax_rates", {
	id: serial("id").primaryKey(),
	name: varchar("name", { length: 50 }).notNull(),
	rate: decimal("rate", { precision: 5, scale: 2 }).notNull(),
	tax_type: varchar("tax_type", { length: 10 }).notNull(),
	created_at: timestamp("created_at").defaultNow(),
});

export const taxRatesRelations = relations(taxRates, ({ many }) => ({
	orderItems: many(orderItems),
}));

// ── Companies ─────────────────────────────────────────────────────────────────
export const companies = pgTable("companies", {
	id: serial("id").primaryKey(),
	name: varchar("name", { length: 255 }).notNull(),
	address: text("address"),
	contact: varchar("contact", { length: 20 }),
	gst_number: varchar("gst_number", { length: 15 }),
	pan: varchar("pan", { length: 10 }),
	financial_year_start: timestamp("financial_year_start"),
	financial_year_end: timestamp("financial_year_end"),
	status: varchar("status", { length: 20 }).default("active"),
	created_at: timestamp("created_at").defaultNow(),
});

export const companiesRelations = relations(companies, ({ many }) => ({
	userCompanies: many(userCompanies),
}));

// ── User Companies ─────────────────────────────────────────────────────────────
export const userCompanies = pgTable("user_companies", {
	id: serial("id").primaryKey(),
	user_id: integer("user_id")
		.references(() => staff.id)
		.notNull(),
	company_id: integer("company_id")
		.references(() => companies.id)
		.notNull(),
	role: varchar("role", { length: 50 }).notNull(),
	permissions: jsonb("permissions").notNull().default({}),
	is_default: boolean("is_default").default(false),
	created_at: timestamp("created_at").defaultNow(),
});

export const userCompaniesRelations = relations(userCompanies, ({ one }) => ({
	user: one(staff, {
		fields: [userCompanies.user_id],
		references: [staff.id],
	}),
	company: one(companies, {
		fields: [userCompanies.company_id],
		references: [companies.id],
	}),
}));

// ── E-way Bills ────────────────────────────────────────────────────────────────
export const eWayBills = pgTable("e_way_bills", {
	id: serial("id").primaryKey(),
	order_id: integer("order_id")
		.references(() => orders.id)
		.notNull(),
	e_way_bill_no: varchar("e_way_bill_no", { length: 50 }).notNull().unique(),
	vehicle_no: varchar("vehicle_no", { length: 50 }),
	mode_of_transport: varchar("mode_of_transport", { length: 20 }).default("road"),
	transporter_name: varchar("transporter_name", { length: 255 }),
	transporter_id: varchar("transporter_id", { length: 100 }),
	generated_at: timestamp("generated_at").defaultNow(),
	expires_at: timestamp("expires_at"),
	valid_until: timestamp("valid_until"),
	status: varchar("status", { length: 20 }).default("active"),
	created_by: integer("created_by").references(() => staff.id),
	created_at: timestamp("created_at").defaultNow(),
	cancelled_at: timestamp("cancelled_at"),
	cancellation_reason: text("cancellation_reason"),
});

export const eWayBillsRelations = relations(eWayBills, ({ one }) => ({
	order: one(orders, {
		fields: [eWayBills.order_id],
		references: [orders.id],
	}),
	createdBy: one(staff, {
		fields: [eWayBills.created_by],
		references: [staff.id],
	}),
}));

// ── Notifications (Extended Phase 40) ──────────────────────────────────────────
export const notifications = pgTable("notifications", {
	id: serial("id").primaryKey(),
	branch_id: integer("branch_id").references(() => branches.id),
	user_id: integer("user_id").references(() => staff.id),
	// Alert type: low_stock | expiry | damage | purchase | sale | payment_due | birthday | loyalty | campaign | info | warning | error
	type: varchar("type", { length: 50 }).default("info").notNull(),
	// Channel: in_app | email | sms | whatsapp | push
	channel: varchar("channel", { length: 20 }).default("in_app").notNull(),
	priority: varchar("priority", { length: 10 }).default("normal"), // low | normal | high | critical
	title: varchar("title", { length: 255 }).notNull(),
	message: text("message"),
	// Template-generated metadata
	template_id: integer("template_id"),
	metadata: jsonb("metadata"), // { product_id, order_id, customer_id, etc. }
	// Read state
	is_read: boolean("is_read").default(false),
	read_by: varchar("read_by", { length: 255 }),
	read_at: timestamp("read_at"),
	// Scheduling / Delivery
	scheduled_at: timestamp("scheduled_at"),
	sent_at: timestamp("sent_at"),
	status: varchar("status", { length: 20 }).default("pending"), // pending | sent | delivered | failed
	// Retry logic
	retry_count: integer("retry_count").default(0),
	last_error: text("last_error"),
	// Reference for deep linking
	reference_type: varchar("reference_type", { length: 50 }),
	reference_id: integer("reference_id"),
	created_at: timestamp("created_at").defaultNow(),
}, (table) => ({
	userReadIdx: index("idx_notifications_user_read").on(
		table.user_id,
		table.is_read,
	),
	branchIdIdx: index("idx_notifications_branch_id").on(table.branch_id),
	createdAtIdx: index("idx_notifications_created_at").on(table.created_at),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
	user: one(staff, {
		fields: [notifications.user_id],
		references: [staff.id],
	}),
}));

// ── Notification Templates ──────────────────────────────────────────────────────
export const notificationTemplates = pgTable("notification_templates", {
	id: serial("id").primaryKey(),
	name: varchar("name", { length: 100 }).notNull().unique(),
	// Alert type it belongs to
	type: varchar("type", { length: 50 }).notNull(),
	channel: varchar("channel", { length: 20 }).default("in_app").notNull(),
	subject: varchar("subject", { length: 255 }), // For email
	// Handlebars-style template: "Hello {{customer_name}}, your order #{{order_id}} is ready."
	body: text("body").notNull(),
	is_active: boolean("is_active").default(true),
	created_at: timestamp("created_at").defaultNow(),
});

// ── Notification Preferences ────────────────────────────────────────────────────
export const notificationPreferences = pgTable("notification_preferences", {
	id: serial("id").primaryKey(),
	user_id: integer("user_id")
		.references(() => staff.id)
		.notNull(),
	// Which alert types are enabled
	type: varchar("type", { length: 50 }).notNull(),
	// Which channels are enabled for this type
	email_enabled: boolean("email_enabled").default(true),
	sms_enabled: boolean("sms_enabled").default(false),
	whatsapp_enabled: boolean("whatsapp_enabled").default(false),
	push_enabled: boolean("push_enabled").default(true),
	in_app_enabled: boolean("in_app_enabled").default(true),
	created_at: timestamp("created_at").defaultNow(),
});

export const notificationPreferencesRelations = relations(
	notificationPreferences,
	({ one }) => ({
		user: one(staff, {
			fields: [notificationPreferences.user_id],
			references: [staff.id],
		}),
	}),
);

// ── Notification Queue ──────────────────────────────────────────────────────────
export const notificationQueue = pgTable("notification_queue", {
	id: serial("id").primaryKey(),
	notification_id: integer("notification_id").references(
		() => notifications.id,
	),
	channel: varchar("channel", { length: 20 }).notNull(),
	recipient: varchar("recipient", { length: 255 }).notNull(), // email/phone/device_token
	payload: jsonb("payload").notNull(), // full rendered message payload
	status: varchar("status", { length: 20 }).default("queued"), // queued | processing | sent | failed
	retry_count: integer("retry_count").default(0),
	next_retry_at: timestamp("next_retry_at"),
	last_error: text("last_error"),
	created_at: timestamp("created_at").defaultNow(),
	processed_at: timestamp("processed_at"),
});

export const notificationQueueRelations = relations(
	notificationQueue,
	({ one }) => ({
		notification: one(notifications, {
			fields: [notificationQueue.notification_id],
			references: [notifications.id],
		}),
	}),
);

// ── Purchases ─────────────────────────────────────────────────────────────────
export const purchases = pgTable("purchases", {
	branch_id: integer("branch_id").references(() => branches.id),
	id: serial("id").primaryKey(),
	po_number: varchar("po_number", { length: 50 }).unique(),
	purchase_request_id: integer("purchase_request_id"),
	grn_number: varchar("grn_number", { length: 50 }).unique(),
	supplier_id: integer("supplier_id")
		.references(() => suppliers.id)
		.notNull(),
	total_amount: decimal("total_amount", { precision: 10, scale: 2 }).notNull(),
	cgst_amount: decimal("cgst_amount", { precision: 10, scale: 2 }).default("0"),
	sgst_amount: decimal("sgst_amount", { precision: 10, scale: 2 }).default("0"),
	igst_amount: decimal("igst_amount", { precision: 10, scale: 2 }).default("0"),
	user_uid: varchar("user_uid", { length: 255 }).notNull(),
	status: varchar("status", { length: 20 }).default("pending"),
	receiving_status: varchar("receiving_status", { length: 30 }).default("pending"),
	invoice_status: varchar("invoice_status", { length: 30 }).default("pending"),
	expected_delivery_date: timestamp("expected_delivery_date"),
	confirmed_delivery_date: timestamp("confirmed_delivery_date"),
	notes: text("notes"),
	terms_and_conditions: text("terms_and_conditions"),
	amount_paid: decimal("amount_paid", { precision: 10, scale: 2 }).default("0"),
	payment_status: varchar("payment_status", { length: 20 }).default("unpaid"), // unpaid, partial, paid
	created_at: timestamp("created_at").defaultNow(),
}, (table) => ({
	branchIdIdx: index("idx_purchases_branch_id").on(table.branch_id),
	supplierIdIdx: index("idx_purchases_supplier_id").on(table.supplier_id),
	statusIdx: index("idx_purchases_status").on(table.status),
	createdAtIdx: index("idx_purchases_created_at").on(table.created_at),
	poNumberIdx: index("idx_purchases_po_number").on(table.po_number),
}));

export const purchasesRelations = relations(purchases, ({ one, many }) => ({
	supplier: one(suppliers, {
		fields: [purchases.supplier_id],
		references: [suppliers.id],
	}),
	purchaseItems: many(purchaseItems),
}));

export const purchaseItems = pgTable(
	"purchase_items",
	{
		id: serial("id").primaryKey(),
		purchase_id: integer("purchase_id")
			.references(() => purchases.id)
			.notNull(),
		product_id: integer("product_id")
			.references(() => products.id)
			.notNull(),
		quantity: decimal("quantity", { precision: 10, scale: 3 })
			.$type<number | string>()
			.notNull(),
		price: decimal("price", { precision: 10, scale: 2 }).notNull(),
		cgst_rate: decimal("cgst_rate", { precision: 5, scale: 2 }),
		sgst_rate: decimal("sgst_rate", { precision: 5, scale: 2 }),
		igst_rate: decimal("igst_rate", { precision: 5, scale: 2 }),
		cgst_amount: decimal("cgst_amount", { precision: 10, scale: 2 }).default(
			"0",
		),
		sgst_amount: decimal("sgst_amount", { precision: 10, scale: 2 }).default(
			"0",
		),
		igst_amount: decimal("igst_amount", { precision: 10, scale: 2 }).default(
			"0",
		),
		created_at: timestamp("created_at").defaultNow(),
	},
	(table) => ({
		purchaseIdIdx: index("idx_purchase_items_purchase_id").on(
			table.purchase_id,
		),
		productIdIdx: index("idx_purchase_items_product_id").on(table.product_id),
	}),
);

export const purchaseItemsRelations = relations(purchaseItems, ({ one }) => ({
	purchase: one(purchases, {
		fields: [purchaseItems.purchase_id],
		references: [purchases.id],
	}),
	product: one(products, {
		fields: [purchaseItems.product_id],
		references: [products.id],
	}),
}));

// ── Expenses ─────────────────────────────────────────────────────────────────
export const expenses = pgTable("expenses", {
	branch_id: integer("branch_id").references(() => branches.id),
	id: serial("id").primaryKey(),
	description: text("description"),
	amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
	expense_category: varchar("expense_category", { length: 50 }),
	payment_method_id: integer("payment_method_id").references(
		() => paymentMethods.id,
	),
	tax_amount: decimal("tax_amount", { precision: 10, scale: 2 }).default("0"),
	user_uid: varchar("user_uid", { length: 255 }).notNull(),
	created_at: timestamp("created_at").defaultNow(),
});

export const expensesRelations = relations(expenses, ({ one }) => ({
	paymentMethod: one(paymentMethods, {
		fields: [expenses.payment_method_id],
		references: [paymentMethods.id],
	}),
}));

// ── Product Categories (Phase 7) ──────────────────────────────────────────────
export const productCategories = pgTable("product_categories", {
	id: serial("id").primaryKey(),
	name: varchar("name", { length: 100 }).notNull(),
	slug: varchar("slug", { length: 100 }).notNull().unique(),
	description: text("description"),
	parent_id: integer("parent_id"),
	image_url: varchar("image_url", { length: 255 }),
	created_at: timestamp("created_at").defaultNow(),
});

export const productCategoryMapping = pgTable("product_category_mapping", {
	id: serial("id").primaryKey(),
	product_id: integer("product_id")
		.references(() => products.id)
		.notNull(),
	category_id: integer("category_id")
		.references(() => productCategories.id)
		.notNull(),
	is_primary: boolean("is_primary").default(true),
	created_at: timestamp("created_at").defaultNow(),
});

export const productCategoriesRelations = relations(
	productCategories,
	({ many, one }) => ({
		children: many(productCategories),
		parent: one(productCategories, {
			fields: [productCategories.parent_id],
			references: [productCategories.id],
		}),
		categoryMappings: many(productCategoryMapping),
	}),
);

export const productCategoryMappingRelations = relations(
	productCategoryMapping,
	({ one }) => ({
		product: one(products, {
			fields: [productCategoryMapping.product_id],
			references: [products.id],
		}),
		category: one(productCategories, {
			fields: [productCategoryMapping.category_id],
			references: [productCategories.id],
		}),
	}),
);

// ── Product Barcodes (Phase 7) ────────────────────────────────────────────────
export const productBarcodes = pgTable(
	"product_barcodes",
	{
		id: serial("id").primaryKey(),
		product_id: integer("product_id")
			.references(() => products.id)
			.notNull(),
		barcode: varchar("barcode", { length: 50 }).notNull(),
		barcode_type: varchar("barcode_type", { length: 20 }).default("EAN-13"),
		is_weighted: boolean("is_weighted").default(false),
		weight_per_unit: decimal("weight_per_unit", { precision: 10, scale: 3 }),
		created_at: timestamp("created_at").defaultNow(),
	},
	(t) => ({
		// No two products may share an active UPC. Scoped to UPC rows so existing
		// EAN-13/other barcode types are unaffected.
		uniq_active_upc: uniqueIndex("uniq_active_upc")
			.on(t.barcode)
			.where(sql`${t.barcode_type} = 'UPC'`),
	}),
);

export const productBarcodesRelations = relations(
	productBarcodes,
	({ one }) => ({
		product: one(products, {
			fields: [productBarcodes.product_id],
			references: [products.id],
		}),
	}),
);

// ── Product Batches (Phase 8) ─────────────────────────────────────────────────
export const productBatches = pgTable("product_batches", {
	id: serial("id").primaryKey(),
	product_id: integer("product_id")
		.references(() => products.id)
		.notNull(),
	batch_number: varchar("batch_number", { length: 50 }).notNull(),
	quantity: decimal("quantity", { precision: 10, scale: 3 })
		.$type<number | string>()
		.notNull()
		.default("0"),
	mrp: decimal("mrp", { precision: 10, scale: 2 }).notNull(),
	selling_price: decimal("selling_price", {
		precision: 10,
		scale: 2,
	}).notNull(),
	purchase_price: decimal("purchase_price", {
		precision: 10,
		scale: 2,
	}).notNull(),
	expiry_date: timestamp("expiry_date"),
	manufacture_date: timestamp("manufacture_date"),
	location: varchar("location", { length: 50 }),
	branch_id: integer("branch_id").references(() => branches.id),
	created_at: timestamp("created_at").defaultNow(),
}, (table) => ({
	productBranchIdx: index("idx_product_batches_product_branch").on(
		table.product_id,
		table.branch_id,
	),
	expiryDateIdx: index("idx_product_batches_expiry").on(table.expiry_date),
}));

export const productBatchesRelations = relations(
	productBatches,
	({ one, many }) => ({
		product: one(products, {
			fields: [productBatches.product_id],
			references: [products.id],
		}),
		branch: one(branches, {
			fields: [productBatches.branch_id],
			references: [branches.id],
		}),
		stockLedgerEntries: many(stockLedger),
	}),
);

// ── Stock Ledger (Phase 8 - FIFO) ──────────────────────────────────────────────
export const stockLedger = pgTable("stock_ledger", {
	branch_id: integer("branch_id").references(() => branches.id),
	id: serial("id").primaryKey(),
	product_id: integer("product_id")
		.references(() => products.id)
		.notNull(),
	batch_id: integer("batch_id").references(() => productBatches.id),
	transaction_type: varchar("transaction_type", { length: 20 }).notNull(), // 'in', 'out', 'adjustment', 'transfer', 'damage', 'expiry'
	quantity: decimal("quantity", { precision: 10, scale: 3 })
		.$type<number | string>()
		.notNull(), // positive for in, negative for out
	unit_cost: decimal("unit_cost", { precision: 10, scale: 2 }).notNull(),
	total_cost: decimal("total_cost", { precision: 10, scale: 2 }).notNull(),
	reference_id: integer("reference_id"), // order_id, purchase_id, adjustment_id
	reference_type: varchar("reference_type", { length: 50 }),
	created_at: timestamp("created_at").defaultNow(),
}, (table) => ({
	txTypeBranchIdx: index("idx_stock_ledger_type_branch").on(table.transaction_type, table.branch_id),
	productIdIdx: index("idx_stock_ledger_product_id").on(table.product_id),
	createdAtIdx: index("idx_stock_ledger_created_at").on(table.created_at),
}));

export const stockLedgerRelations = relations(stockLedger, ({ one }) => ({
	product: one(products, {
		fields: [stockLedger.product_id],
		references: [products.id],
	}),
	batch: one(productBatches, {
		fields: [stockLedger.batch_id],
		references: [productBatches.id],
	}),
}));

// ── Branch Locations (Phase 9) ──────────────────────────────────────────────
export const branchLocations = pgTable("branch_locations", {
	id: serial("id").primaryKey(),
	branch_id: integer("branch_id")
		.references(() => branches.id)
		.notNull(),
	name: varchar("name", { length: 50 }).notNull(), // e.g., A-01, B-02
	section: varchar("section", { length: 20 }),
	aisle: varchar("aisle", { length: 20 }),
	shelf: varchar("shelf", { length: 20 }),
	level: varchar("level", { length: 10 }),
	location_type: varchar("location_type", { length: 20 }).default("storage"), // storage, picking, quarantine, damage
	capacity: integer("capacity").default(0),
	current_stock: decimal("current_stock", { precision: 10, scale: 3 })
		.$type<number | string>()
		.default("0"),
	is_active: boolean("is_active").default(true),
	created_at: timestamp("created_at").defaultNow(),
});

export const branchLocationsRelations = relations(
	branchLocations,
	({ one, many }) => ({
		branch: one(branches, {
			fields: [branchLocations.branch_id],
			references: [branches.id],
		}),
		locationBarcodes: many(locationBarcodes),
		batchStock: many(batchStock),
	}),
);

// ── Location Barcodes (Phase 9) ──────────────────────────────────────────────
export const locationBarcodes = pgTable("location_barcodes", {
	id: serial("id").primaryKey(),
	location_id: integer("location_id")
		.references(() => branchLocations.id)
		.notNull(),
	barcode: varchar("barcode", { length: 50 }).notNull().unique(),
	barcode_type: varchar("barcode_type", { length: 20 }).default("QR"),
	is_primary: boolean("is_primary").default(false),
	created_at: timestamp("created_at").defaultNow(),
});

export const locationBarcodesRelations = relations(
	locationBarcodes,
	({ one }) => ({
		location: one(branchLocations, {
			fields: [locationBarcodes.location_id],
			references: [branchLocations.id],
		}),
	}),
);

// ── Batch Stock (Phase 9 - Location-based stock) ────────────────────────────────
export const batchStock = pgTable("batch_stock", {
	id: serial("id").primaryKey(),
	batch_id: integer("batch_id")
		.references(() => productBatches.id)
		.notNull(),
	location_id: integer("location_id")
		.references(() => branchLocations.id)
		.notNull(),
	quantity: decimal("quantity", { precision: 10, scale: 3 })
		.$type<number | string>()
		.notNull()
		.default("0"),
	min_quantity: integer("min_quantity").default(0),
	max_quantity: integer("max_quantity").default(0),
	created_at: timestamp("created_at").defaultNow(),
});

export const batchStockRelations = relations(batchStock, ({ one }) => ({
	batch: one(productBatches, {
		fields: [batchStock.batch_id],
		references: [productBatches.id],
	}),
	location: one(branchLocations, {
		fields: [batchStock.location_id],
		references: [branchLocations.id],
	}),
}));

// ── Pick Lists (Phase 9) ───────────────────────────────────────────────────────
export const pickLists = pgTable(
	"pick_lists",
	{
		id: serial("id").primaryKey(),
		order_id: integer("order_id").references(() => orders.id),
		reference_type: varchar("reference_type", { length: 50 }).notNull(), // 'sale', 'purchase_return', 'transfer'
		reference_id: integer("reference_id").notNull(),
		status: varchar("status", { length: 20 }).default("pending"), // pending, assigned, picking, completed, cancelled
		assigned_to: integer("assigned_to").references(() => staff.id),
		priority: varchar("priority", { length: 10 }).default("normal"), // low, normal, high, urgent
		created_at: timestamp("created_at").defaultNow(),
		completed_at: timestamp("completed_at"),
	},
	(table) => ({
		statusIdx: index("idx_pick_lists_status").on(table.status),
		assignedToIdx: index("idx_pick_lists_assigned_to").on(table.assigned_to),
		orderIdIdx: index("idx_pick_lists_order_id").on(table.order_id),
	}),
);

export const pickListsRelations = relations(pickLists, ({ one, many }) => ({
	order: one(orders, {
		fields: [pickLists.order_id],
		references: [orders.id],
	}),
	assignedTo: one(staff, {
		fields: [pickLists.assigned_to],
		references: [staff.id],
	}),
	pickListItems: many(pickListItems),
	pickingExceptions: many(pickingExceptions),
}));

// ── Pick List Items (Phase 9) ────────────────────────────────────────────────
export const pickListItems = pgTable("pick_list_items", {
	id: serial("id").primaryKey(),
	pick_list_id: integer("pick_list_id")
		.references(() => pickLists.id)
		.notNull(),
	product_id: integer("product_id")
		.references(() => products.id)
		.notNull(),
	batch_id: integer("batch_id").references(() => productBatches.id),
	location_id: integer("location_id").references(() => branchLocations.id),
	quantity_ordered: decimal("quantity_ordered", { precision: 10, scale: 3 })
		.$type<number | string>()
		.notNull(),
	quantity_picked: decimal("quantity_picked", { precision: 10, scale: 3 })
		.$type<number | string>()
		.default("0"),
	status: varchar("status", { length: 20 }).default("pending"), // pending, picked, partial, missing
	picked_by: integer("picked_by").references(() => staff.id),
	picked_at: timestamp("picked_at"),
	created_at: timestamp("created_at").defaultNow(),
});

export const pickListItemsRelations = relations(pickListItems, ({ one, many }) => ({
	pickList: one(pickLists, {
		fields: [pickListItems.pick_list_id],
		references: [pickLists.id],
	}),
	product: one(products, {
		fields: [pickListItems.product_id],
		references: [products.id],
	}),
	batch: one(productBatches, {
		fields: [pickListItems.batch_id],
		references: [productBatches.id],
	}),
	location: one(branchLocations, {
		fields: [pickListItems.location_id],
		references: [branchLocations.id],
	}),
	pickedBy: one(staff, {
		fields: [pickListItems.picked_by],
		references: [staff.id],
	}),
	pickingExceptions: many(pickingExceptions),
}));

// ── Picking Exceptions (Partial Picking & Stock Shortage) ────────────────────
export const pickingExceptions = pgTable(
	"picking_exceptions",
	{
		id: serial("id").primaryKey(),
		pick_list_id: integer("pick_list_id")
			.references(() => pickLists.id)
			.notNull(),
		pick_list_item_id: integer("pick_list_item_id")
			.references(() => pickListItems.id)
			.notNull(),
		order_id: integer("order_id").references(() => orders.id),
		product_id: integer("product_id")
			.references(() => products.id)
			.notNull(),
		branch_id: integer("branch_id").references(() => branches.id),
		location_id: integer("location_id").references(() => branchLocations.id),
		quantity_ordered: decimal("quantity_ordered", { precision: 10, scale: 3 })
			.$type<number | string>()
			.notNull(),
		quantity_picked: decimal("quantity_picked", { precision: 10, scale: 3 })
			.$type<number | string>()
			.notNull(),
		quantity_damaged: decimal("quantity_damaged", { precision: 10, scale: 3 })
			.$type<number | string>()
			.default("0"),
		quantity_missing: decimal("quantity_missing", { precision: 10, scale: 3 })
			.$type<number | string>()
			.default("0"),
		reason: varchar("reason", { length: 100 }).notNull(),
		remarks: text("remarks"),
		photo_url: text("photo_url"),
		reported_by: integer("reported_by")
			.references(() => staff.id)
			.notNull(),
		status: varchar("status", { length: 50 }).notNull().default("PENDING_REVIEW"), // PENDING_REVIEW, APPROVED_PARTIAL, REASSIGNED, MARKED_DAMAGED, REJECTED
		manager_notes: text("manager_notes"),
		resolved_by: integer("resolved_by").references(() => staff.id),
		resolved_at: timestamp("resolved_at"),
		replacement_task_id: integer("replacement_task_id"),
		created_at: timestamp("created_at").defaultNow(),
		updated_at: timestamp("updated_at").defaultNow(),
	},
	(table) => ({
		pickListIdIdx: index("idx_picking_exceptions_pick_list_id").on(table.pick_list_id),
		orderIdIdx: index("idx_picking_exceptions_order_id").on(table.order_id),
		productIdIdx: index("idx_picking_exceptions_product_id").on(table.product_id),
		statusIdx: index("idx_picking_exceptions_status").on(table.status),
	}),
);

export const pickingExceptionsRelations = relations(pickingExceptions, ({ one }) => ({
	pickList: one(pickLists, {
		fields: [pickingExceptions.pick_list_id],
		references: [pickLists.id],
	}),
	pickListItem: one(pickListItems, {
		fields: [pickingExceptions.pick_list_item_id],
		references: [pickListItems.id],
	}),
	order: one(orders, {
		fields: [pickingExceptions.order_id],
		references: [orders.id],
	}),
	product: one(products, {
		fields: [pickingExceptions.product_id],
		references: [products.id],
	}),
	branch: one(branches, {
		fields: [pickingExceptions.branch_id],
		references: [branches.id],
	}),
	location: one(branchLocations, {
		fields: [pickingExceptions.location_id],
		references: [branchLocations.id],
	}),
	reportedBy: one(staff, {
		fields: [pickingExceptions.reported_by],
		references: [staff.id],
		relationName: "pickingExceptionReportedBy",
	}),
	resolvedBy: one(staff, {
		fields: [pickingExceptions.resolved_by],
		references: [staff.id],
		relationName: "pickingExceptionResolvedBy",
	}),
}));

// ── Packages (For Packer & Checker Phase) ──────────────────────────────────
export const packages = pgTable("packages", {
	id: serial("id").primaryKey(),
	order_id: integer("order_id")
		.references(() => orders.id)
		.notNull(),
	pick_list_id: integer("pick_list_id").references(() => pickLists.id),
	package_number: varchar("package_number", { length: 100 }).notNull().unique(), // e.g. PKG-2024-001
	status: varchar("status", { length: 50 }).default("packing"), // packing, packed, checking, checked, ready_for_dispatch, dispatched
	packed_by: integer("packed_by").references(() => staff.id),
	checked_by: integer("checked_by").references(() => staff.id),
	packed_at: timestamp("packed_at"),
	checked_at: timestamp("checked_at"),
	weight: decimal("weight", { precision: 10, scale: 2 }),
	dimensions: varchar("dimensions", { length: 100 }), // L x W x H
	notes: text("notes"),
	created_at: timestamp("created_at").defaultNow(),
}, (table) => ({
	statusIdx: index("idx_packages_status").on(table.status),
	orderIdIdx: index("idx_packages_order_id").on(table.order_id),
	packedAtIdx: index("idx_packages_packed_at").on(table.packed_at),
}));

export const packagesRelations = relations(packages, ({ one, many }) => ({
	order: one(orders, {
		fields: [packages.order_id],
		references: [orders.id],
	}),
	pickList: one(pickLists, {
		fields: [packages.pick_list_id],
		references: [pickLists.id],
	}),
	packer: one(staff, {
		fields: [packages.packed_by],
		references: [staff.id],
	}),
	checker: one(staff, {
		fields: [packages.checked_by],
		references: [staff.id],
	}),
	items: many(packageItems),
}));

export const packageItems = pgTable("package_items", {
	id: serial("id").primaryKey(),
	package_id: integer("package_id")
		.references(() => packages.id)
		.notNull(),
	product_id: integer("product_id")
		.references(() => products.id)
		.notNull(),
	quantity: decimal("quantity", { precision: 10, scale: 3 })
		.$type<number | string>()
		.notNull(),
	created_at: timestamp("created_at").defaultNow(),
});

export const packageItemsRelations = relations(packageItems, ({ one }) => ({
	package: one(packages, {
		fields: [packageItems.package_id],
		references: [packages.id],
	}),
	product: one(products, {
		fields: [packageItems.product_id],
		references: [products.id],
	}),
}));

// ── Put Lists (Phase 9) ───────────────────────────────────────────────────────
export const putLists = pgTable("put_lists", {
	id: serial("id").primaryKey(),
	reference_type: varchar("reference_type", { length: 50 }).notNull(), // 'purchase', 'sale_return', 'damage', 'missing_stock'
	reference_id: integer("reference_id").notNull(),
	status: varchar("status", { length: 20 }).default("pending"), // pending, assigned, putting, completed, cancelled
	assigned_to: integer("assigned_to").references(() => staff.id),
	created_at: timestamp("created_at").defaultNow(),
	completed_at: timestamp("completed_at"),
});

export const putListsRelations = relations(putLists, ({ one, many }) => ({
	assignedTo: one(staff, {
		fields: [putLists.assigned_to],
		references: [staff.id],
	}),
	putListItems: many(putListItems),
}));

// ── Put List Items (Phase 9) ────────────────────────────────────────────────
export const putListItems = pgTable("put_list_items", {
	id: serial("id").primaryKey(),
	put_list_id: integer("put_list_id")
		.references(() => putLists.id)
		.notNull(),
	product_id: integer("product_id")
		.references(() => products.id)
		.notNull(),
	batch_id: integer("batch_id").references(() => productBatches.id),
	location_id: integer("location_id").references(() => branchLocations.id),
	quantity: decimal("quantity", { precision: 10, scale: 3 })
		.$type<number | string>()
		.notNull(),
	status: varchar("status", { length: 20 }).default("pending"), // pending, put, partial
	put_by: integer("put_by").references(() => staff.id),
	put_at: timestamp("put_at"),
	created_at: timestamp("created_at").defaultNow(),
});

export const putListItemsRelations = relations(putListItems, ({ one }) => ({
	putList: one(putLists, {
		fields: [putListItems.put_list_id],
		references: [putLists.id],
	}),
	product: one(products, {
		fields: [putListItems.product_id],
		references: [products.id],
	}),
	batch: one(productBatches, {
		fields: [putListItems.batch_id],
		references: [productBatches.id],
	}),
	location: one(branchLocations, {
		fields: [putListItems.location_id],
		references: [branchLocations.id],
	}),
	putBy: one(staff, {
		fields: [putListItems.put_by],
		references: [staff.id],
	}),
}));

// ── Branch Damage (Phase 9) ────────────────────────────────────────────────
export const branchDamage = pgTable("branch_damage", {
	id: serial("id").primaryKey(),
	location_id: integer("location_id")
		.references(() => branchLocations.id)
		.notNull(),
	product_id: integer("product_id")
		.references(() => products.id)
		.notNull(),
	batch_id: integer("batch_id").references(() => productBatches.id),
	quantity: decimal("quantity", { precision: 10, scale: 3 })
		.$type<number | string>()
		.notNull(),
	reason: text("reason"),
	reported_by: integer("reported_by")
		.references(() => staff.id)
		.notNull(),
	verified: boolean("verified").default(false),
	verified_by: integer("verified_by").references(() => staff.id),
	verified_at: timestamp("verified_at"),
	created_at: timestamp("created_at").defaultNow(),
});

export const branchDamageRelations = relations(branchDamage, ({ one }) => ({
	location: one(branchLocations, {
		fields: [branchDamage.location_id],
		references: [branchLocations.id],
	}),
	product: one(products, {
		fields: [branchDamage.product_id],
		references: [products.id],
	}),
	batch: one(productBatches, {
		fields: [branchDamage.batch_id],
		references: [productBatches.id],
	}),
	reportedBy: one(staff, {
		fields: [branchDamage.reported_by],
		references: [staff.id],
	}),
	verifiedBy: one(staff, {
		fields: [branchDamage.verified_by],
		references: [staff.id],
	}),
}));

// ── Stock Ledger Relations (Extended) ──────────────────────────────────────
export const stockLedgerRelationsExtended = relations(
	stockLedger,
	({ one }) => ({
		product: one(products, {
			fields: [stockLedger.product_id],
			references: [products.id],
		}),
		batch: one(productBatches, {
			fields: [stockLedger.batch_id],
			references: [productBatches.id],
		}),
		branchLocation: one(branchLocations, {
			fields: [stockLedger.reference_id],
			references: [branchLocations.id],
		}),
	}),
);

// ── Products Relations (Extended) ──────────────────────────────────────
export const productsRelationsExtended = relations(products, ({ many }) => ({
	orderItems: many(orderItems),
	productCategories: many(productCategoryMapping),
	productBarcodes: many(productBarcodes),
	productBatches: many(productBatches),
	stockLedgerEntries: many(stockLedger),
	branchDamage: many(branchDamage),
}));

// ── Pack Lists (Phase 9) ───────────────────────────────────────────────────────
export const packLists = pgTable("pack_lists", {
	id: serial("id").primaryKey(),
	pick_list_id: integer("pick_list_id")
		.references(() => pickLists.id)
		.notNull(),
	status: varchar("status", { length: 20 }).default("pending"), // pending, packed, shipped
	packed_by: integer("packed_by").references(() => staff.id),
	tracking_number: varchar("tracking_number", { length: 100 }),
	created_at: timestamp("created_at").defaultNow(),
	packed_at: timestamp("packed_at"),
});

export const packListsRelations = relations(packLists, ({ one }) => ({
	pickList: one(pickLists, {
		fields: [packLists.pick_list_id],
		references: [pickLists.id],
	}),
	packedBy: one(staff, {
		fields: [packLists.packed_by],
		references: [staff.id],
	}),
}));

// ── Stock Audits (Phase 10) ───────────────────────────────────────────────────────
export const stockAudits = pgTable("stock_audits", {
	id: serial("id").primaryKey(),
	audit_number: varchar("audit_number", { length: 50 }),
	title: varchar("title", { length: 255 }),
	branch_id: integer("branch_id")
		.references(() => branches.id)
		.notNull(),
	status: varchar("status", { length: 30 }).default("planned"), // planned, scheduled, in_progress, submitted, under_review, completed, escalated, cancelled, reconciled
	priority: varchar("priority", { length: 20 }).default("medium"), // low, medium, high, urgent
	counting_method: varchar("counting_method", { length: 20 }).default("blind"), // blind, assisted
	auditor_id: integer("auditor_id").references(() => staff.id),
	assigned_by: integer("assigned_by").references(() => staff.id),
	assigned_at: timestamp("assigned_at"),
	start_date: timestamp("start_date"),
	audit_type: varchar("audit_type", { length: 50 }).default("physical_count"),
	location_name: varchar("location_name", { length: 255 }),
	due_date: timestamp("due_date"),
	notes: text("notes"),
	review_notes: text("review_notes"),
	reconciled_by: integer("reconciled_by").references(() => staff.id),
	reconciled_at: timestamp("reconciled_at"),
	created_at: timestamp("created_at").defaultNow(),
	completed_at: timestamp("completed_at"),
});

export const stockAuditsRelations = relations(stockAudits, ({ one, many }) => ({
	branch: one(branches, {
		fields: [stockAudits.branch_id],
		references: [branches.id],
	}),
	auditor: one(staff, {
		fields: [stockAudits.auditor_id],
		references: [staff.id],
	}),
	assigner: one(staff, {
		fields: [stockAudits.assigned_by],
		references: [staff.id],
	}),
	reconciler: one(staff, {
		fields: [stockAudits.reconciled_by],
		references: [staff.id],
	}),
	auditItems: many(stockAuditItems),
}));

// ── Stock Audit Items (Phase 10) ──────────────────────────────────────────────────
export const stockAuditItems = pgTable("stock_audit_items", {
	id: serial("id").primaryKey(),
	audit_id: integer("audit_id")
		.references(() => stockAudits.id)
		.notNull(),
	product_id: integer("product_id")
		.references(() => products.id)
		.notNull(),
	location_id: integer("location_id").references(() => branchLocations.id),
	expected_qty: integer("expected_qty").notNull(),
	counted_qty: integer("counted_qty"),
	status: varchar("status", { length: 30 }).default("pending"), // pending, match, mismatch, recount_requested, recounted, accepted, escalated, reconciled
	recount_qty: integer("recount_qty"),
	recount_by: integer("recount_by").references(() => staff.id),
	recount_notes: text("recount_notes"),
	recount_requested_at: timestamp("recount_requested_at"),
	final_accepted_qty: integer("final_accepted_qty"),
	variance_qty: integer("variance_qty"),
	adjustment_status: varchar("adjustment_status", { length: 30 }).default("none"), // none, pending_approval, approved, rejected, posted
	adjustment_id: integer("adjustment_id").references(() => stockAdjustments.id),
	discrepancy_reason: varchar("discrepancy_reason", { length: 100 }),
	remarks: text("remarks"),
	submitted_at: timestamp("submitted_at"),
	created_at: timestamp("created_at").defaultNow(),
});

export const stockAuditItemsRelations = relations(
	stockAuditItems,
	({ one, many }) => ({
		audit: one(stockAudits, {
			fields: [stockAuditItems.audit_id],
			references: [stockAudits.id],
		}),
		product: one(products, {
			fields: [stockAuditItems.product_id],
			references: [products.id],
		}),
		location: one(branchLocations, {
			fields: [stockAuditItems.location_id],
			references: [branchLocations.id],
		}),
		discrepancies: many(auditDiscrepancies),
	}),
);

// ── Audit Discrepancies (Phase 10) ────────────────────────────────────────────────
export const auditDiscrepancies = pgTable("audit_discrepancies", {
	id: serial("id").primaryKey(),
	audit_item_id: integer("audit_item_id")
		.references(() => stockAuditItems.id)
		.notNull(),
	discrepancy_type: varchar("discrepancy_type", { length: 30 }).notNull(), // shortage, excess, missing, damage, expiry, wrong_location, pna
	quantity: integer("quantity").notNull(),
	variance_value: decimal("variance_value", { precision: 10, scale: 2 }),
	resolved_by: integer("resolved_by").references(() => staff.id),
	resolution_status: varchar("resolution_status", { length: 20 }).default(
		"pending",
	), // pending, approved, rejected, investigated
	reason: text("reason"),
	investigation_notes: text("investigation_notes"),
	created_at: timestamp("created_at").defaultNow(),
	resolved_at: timestamp("resolved_at"),
});

export const auditDiscrepanciesRelations = relations(
	auditDiscrepancies,
	({ one }) => ({
		auditItem: one(stockAuditItems, {
			fields: [auditDiscrepancies.audit_item_id],
			references: [stockAuditItems.id],
		}),
		resolvedBy: one(staff, {
			fields: [auditDiscrepancies.resolved_by],
			references: [staff.id],
		}),
	}),
);

// ── Missing Stock Queue (Phase 10) ────────────────────────────────────────────────
export const missingStockQueue = pgTable("missing_stock_queue", {
	id: serial("id").primaryKey(),
	product_id: integer("product_id")
		.references(() => products.id)
		.notNull(),
	audit_id: integer("audit_id").references(() => stockAudits.id),
	quantity: decimal("quantity", { precision: 10, scale: 3 })
		.$type<number | string>()
		.notNull(),
	status: varchar("status", { length: 20 }).default("missing"), // missing, found, written_off
	created_at: timestamp("created_at").defaultNow(),
	resolved_at: timestamp("resolved_at"),
});

export const missingStockQueueRelations = relations(
	missingStockQueue,
	({ one }) => ({
		product: one(products, {
			fields: [missingStockQueue.product_id],
			references: [products.id],
		}),
		audit: one(stockAudits, {
			fields: [missingStockQueue.audit_id],
			references: [stockAudits.id],
		}),
	}),
);

// ── Coupons (Phase 11) ────────────────────────────────────────────────────────────
export const coupons = pgTable("coupons", {
	id: serial("id").primaryKey(),
	code: varchar("code", { length: 50 }).notNull().unique(),
	discount_type: varchar("discount_type", { length: 20 }).default("percentage"), // percentage, flat
	discount_value: decimal("discount_value", {
		precision: 10,
		scale: 2,
	}).notNull(),
	min_order_value: decimal("min_order_value", {
		precision: 10,
		scale: 2,
	}).default("0"),
	category_id: integer("category_id").references(() => productCategories.id),
	valid_from: timestamp("valid_from"),
	valid_until: timestamp("valid_until"),
	usage_limit: integer("usage_limit"),
	usage_count: integer("usage_count").default(0),
	is_active: boolean("is_active").default(true),
	created_at: timestamp("created_at").defaultNow(),
});

// ── Order Audits (Phase 11) ───────────────────────────────────────────────────────
export const orderAudits = pgTable("order_audits", {
	id: serial("id").primaryKey(),
	order_id: integer("order_id")
		.references(() => orders.id)
		.notNull(),
	action: varchar("action", { length: 20 }).notNull(), // edit, delete
	changed_by: integer("changed_by").references(() => staff.id),
	previous_state: jsonb("previous_state"),
	reason: text("reason"),
	created_at: timestamp("created_at").defaultNow(),
});

export const orderAuditsRelations = relations(orderAudits, ({ one }) => ({
	order: one(orders, {
		fields: [orderAudits.order_id],
		references: [orders.id],
	}),
	changedBy: one(staff, {
		fields: [orderAudits.changed_by],
		references: [staff.id],
	}),
}));

export const couponsRelations = relations(coupons, ({ one, many }) => ({
	category: one(productCategories, {
		fields: [coupons.category_id],
		references: [productCategories.id],
	}),
	orders: many(orders),
}));

// ── Daily Product Discounts (Warehouse Daily Offers) ──────────────────────────
export const dailyProductDiscounts = pgTable(
	"daily_product_discounts",
	{
		id: serial("id").primaryKey(),
		product_id: integer("product_id")
			.references(() => products.id)
			.notNull(),
		branch_id: integer("branch_id").references(() => branches.id),
		original_price: decimal("original_price", { precision: 10, scale: 2 }).notNull(),
		discounted_price: decimal("discounted_price", { precision: 10, scale: 2 }).notNull(),
		discount_percent: decimal("discount_percent", { precision: 5, scale: 2 }),
		discount_type: varchar("discount_type", { length: 20 }).default("fixed_price"), // fixed_price, percentage, flat_off
		discount_value: decimal("discount_value", { precision: 10, scale: 2 }),
		effective_date: date("effective_date").notNull(), // 'YYYY-MM-DD'
		end_date: date("end_date"), // optional range
		reason: text("reason").notNull(),
		notes: text("notes"),
		is_active: boolean("is_active").default(true),
		created_by_uid: varchar("created_by_uid", { length: 255 }),
		created_at: timestamp("created_at").defaultNow(),
		updated_at: timestamp("updated_at")
			.defaultNow()
			.$onUpdateFn(() => new Date()),
	},
	(t) => ({
		idx_daily_disc_prod_date: index("idx_daily_disc_prod_date").on(
			t.product_id,
			t.effective_date,
			t.is_active,
		),
	}),
);

export const dailyProductDiscountsRelations = relations(
	dailyProductDiscounts,
	({ one }) => ({
		product: one(products, {
			fields: [dailyProductDiscounts.product_id],
			references: [products.id],
		}),
		branch: one(branches, {
			fields: [dailyProductDiscounts.branch_id],
			references: [branches.id],
		}),
	}),
);

// ── Daily Product Pricing (Locked Day-Wise Selling & Cost Prices) ──────────────
export const dailyProductPricing = pgTable(
	"daily_product_pricing",
	{
		id: serial("id").primaryKey(),
		product_id: integer("product_id")
			.references(() => products.id)
			.notNull(),
		branch_id: integer("branch_id").references(() => branches.id),
		pricing_date: varchar("pricing_date", { length: 10 }).notNull(), // 'YYYY-MM-DD'
		cost_price: decimal("cost_price", { precision: 10, scale: 2 }).notNull(),
		selling_price: decimal("selling_price", { precision: 10, scale: 2 }).notNull(),
		is_locked: boolean("is_locked").default(true),
		locked_at: timestamp("locked_at").defaultNow(),
		notes: text("notes"),
		created_by_uid: varchar("created_by_uid", { length: 255 }),
		created_at: timestamp("created_at").defaultNow(),
		updated_at: timestamp("updated_at")
			.defaultNow()
			.$onUpdateFn(() => new Date()),
	},
	(t) => ({
		idx_daily_pricing_prod_date: index("idx_daily_pricing_prod_date").on(
			t.product_id,
			t.pricing_date,
			t.branch_id,
		),
	}),
);

export const dailyProductPricingRelations = relations(
	dailyProductPricing,
	({ one }) => ({
		product: one(products, {
			fields: [dailyProductPricing.product_id],
			references: [products.id],
		}),
		branch: one(branches, {
			fields: [dailyProductPricing.branch_id],
			references: [branches.id],
		}),
	}),
);


// ── Balance Snapshots (Phase 12) ──────────────────────────────────────────────────
export const balanceSnapshots = pgTable("balance_snapshots", {
	id: serial("id").primaryKey(),
	month: integer("month").notNull(),
	year: integer("year").notNull(),
	closing_balance: decimal("closing_balance", {
		precision: 12,
		scale: 2,
	}).notNull(),
	created_at: timestamp("created_at").defaultNow(),
});

// ── Customer Ledger (Phase 13 & Reconciliation) ──────────────────────────────────
export const customerLedger = pgTable("customer_ledger", {
	id: serial("id").primaryKey(),
	customer_id: integer("customer_id")
		.references(() => customers.id)
		.notNull(),
	type: varchar("type", { length: 20 }).notNull(), // 'points', 'credit', 'outstanding', 'adjustment'
	balance_type: varchar("balance_type", { length: 30 }).default("credit"), // 'outstanding', 'advance', 'adjustment'
	amount: decimal("amount", { precision: 12, scale: 2 }).notNull(), // magnitude of entry
	remaining_amount: decimal("remaining_amount", { precision: 12, scale: 2 }).default("0"), // unapplied/available amount
	status: varchar("status", { length: 30 }).default("open"), // 'open', 'partially_adjusted', 'closed'
	payment_method: varchar("payment_method", { length: 50 }), // Cash, UPI, Split, etc.
	reason: text("reason").notNull(),
	reference_id: integer("reference_id"), // e.g. order_id or return_id
	original_invoice_id: integer("original_invoice_id"),
	applied_invoice_id: integer("applied_invoice_id"),
	created_by: integer("created_by").references(() => staff.id),
	created_at: timestamp("created_at").defaultNow(),
});

export const customerLedgerRelations = relations(customerLedger, ({ one }) => ({
	customer: one(customers, {
		fields: [customerLedger.customer_id],
		references: [customers.id],
	}),
}));

// ── Sales Returns ────────────────────────────────────────────────────────────
export const salesReturns = pgTable("sales_returns", {
	branch_id: integer("branch_id").references(() => branches.id),
	id: serial("id").primaryKey(),
	order_id: integer("order_id")
		.references(() => orders.id)
		.notNull(),
	customer_id: integer("customer_id")
		.references(() => customers.id)
		.notNull(),
	total_amount: decimal("total_amount", { precision: 10, scale: 2 }).notNull(),
	cgst_amount: decimal("cgst_amount", { precision: 10, scale: 2 }).default("0"),
	sgst_amount: decimal("sgst_amount", { precision: 10, scale: 2 }).default("0"),
	igst_amount: decimal("igst_amount", { precision: 10, scale: 2 }).default("0"),
	status: varchar("status", { length: 20 }).default("pending"), // pending, processed, cancelled
	reason: text("reason"),
	notes: text("notes"),
	user_uid: varchar("user_uid", { length: 255 }).notNull(),
	created_at: timestamp("created_at").defaultNow(),
});

export const salesReturnItems = pgTable("sales_return_items", {
	id: serial("id").primaryKey(),
	return_id: integer("return_id")
		.references(() => salesReturns.id)
		.notNull(),
	product_id: integer("product_id")
		.references(() => products.id)
		.notNull(),
	quantity: decimal("quantity", { precision: 10, scale: 3 })
		.$type<number | string>()
		.notNull(),
	price: decimal("price", { precision: 10, scale: 2 }).notNull(),
	refund_amount: decimal("refund_amount", {
		precision: 10,
		scale: 2,
	}).notNull(),
	condition: varchar("condition", { length: 50 }).default("good"),
	reason: text("reason"),
	created_at: timestamp("created_at").defaultNow(),
});

export const salesReturnsRelations = relations(
	salesReturns,
	({ one, many }) => ({
		order: one(orders, {
			fields: [salesReturns.order_id],
			references: [orders.id],
		}),
		customer: one(customers, {
			fields: [salesReturns.customer_id],
			references: [customers.id],
		}),
		returnItems: many(salesReturnItems),
	}),
);

export const salesReturnItemsRelations = relations(
	salesReturnItems,
	({ one }) => ({
		salesReturn: one(salesReturns, {
			fields: [salesReturnItems.return_id],
			references: [salesReturns.id],
		}),
		product: one(products, {
			fields: [salesReturnItems.product_id],
			references: [products.id],
		}),
	}),
);

// ── Purchase Returns (Phase 14) ──────────────────────────────────────────────────
export const purchaseReturns = pgTable("purchase_returns", {
	branch_id: integer("branch_id").references(() => branches.id),
	id: serial("id").primaryKey(),
	purchase_id: integer("purchase_id")
		.references(() => purchases.id)
		.notNull(),
	supplier_id: integer("supplier_id")
		.references(() => suppliers.id)
		.notNull(),
	total_amount: decimal("total_amount", { precision: 10, scale: 2 }).notNull(),
	status: varchar("status", { length: 20 }).default("pending"), // pending, processed, cancelled
	reason: text("reason"),
	notes: text("notes"),
	user_uid: varchar("user_uid", { length: 255 }).notNull(),
	created_at: timestamp("created_at").defaultNow(),
});

export const purchaseReturnItems = pgTable("purchase_return_items", {
	id: serial("id").primaryKey(),
	return_id: integer("return_id")
		.references(() => purchaseReturns.id)
		.notNull(),
	product_id: integer("product_id")
		.references(() => products.id)
		.notNull(),
	batch_id: integer("batch_id").references(() => productBatches.id),
	quantity: decimal("quantity", { precision: 10, scale: 3 })
		.$type<number | string>()
		.notNull(),
	refund_amount: decimal("refund_amount", {
		precision: 10,
		scale: 2,
	}).notNull(),
	created_at: timestamp("created_at").defaultNow(),
});

export const purchaseReturnsRelations = relations(
	purchaseReturns,
	({ one, many }) => ({
		purchase: one(purchases, {
			fields: [purchaseReturns.purchase_id],
			references: [purchases.id],
		}),
		supplier: one(suppliers, {
			fields: [purchaseReturns.supplier_id],
			references: [suppliers.id],
		}),
		returnItems: many(purchaseReturnItems),
	}),
);

export const purchaseReturnItemsRelations = relations(
	purchaseReturnItems,
	({ one }) => ({
		purchaseReturn: one(purchaseReturns, {
			fields: [purchaseReturnItems.return_id],
			references: [purchaseReturns.id],
		}),
		product: one(products, {
			fields: [purchaseReturnItems.product_id],
			references: [products.id],
		}),
		batch: one(productBatches, {
			fields: [purchaseReturnItems.batch_id],
			references: [productBatches.id],
		}),
	}),
);

// ── Sync Engine ─────────────────────────────────────────────────────────────
export const pendingSync = pgTable("pending_sync", {
	id: varchar("id", { length: 36 }).primaryKey(), // UUID idempotency key
	branch_id: integer("branch_id").references(() => branches.id),
	operation_type: varchar("operation_type", { length: 50 }).notNull(), // e.g. "CREATE_ORDER", "UPDATE_CUSTOMER"
	entity_type: varchar("entity_type", { length: 50 }).notNull(), // e.g. "order", "customer"
	entity_id: integer("entity_id"), // Local ID reference (optional if purely based on payload)
	payload: jsonb("payload").notNull(), // The complete JSON representation of the mutated entity
	status: varchar("status", { length: 20 }).default("pending"), // pending, synced, failed
	retry_count: integer("retry_count").default(0),
	last_error: text("last_error"),
	created_at: timestamp("created_at").defaultNow(),
	updated_at: timestamp("updated_at").defaultNow(),
});

// ── App Settings ────────────────────────────────────────────────────────────
export const settings = pgTable("settings", {
	id: serial("id").primaryKey(),
	branch_id: integer("branch_id").references(() => branches.id), // null = Global Setting
	key: varchar("key", { length: 100 }).notNull(), // e.g. "business_name", "invoice_prefix"
	value: jsonb("value").notNull(),
	created_at: timestamp("created_at").defaultNow(),
	updated_at: timestamp("updated_at").defaultNow(),
});

// ── Staff Attendance ────────────────────────────────────────────────────────
export const staffAttendance = pgTable("staff_attendance", {
	id: serial("id").primaryKey(),
	staff_id: integer("staff_id")
		.references(() => staff.id)
		.notNull(),
	branch_id: integer("branch_id").references(() => branches.id),
	date: date("date").notNull(), // YYYY-MM-DD
	clock_in_time: timestamp("clock_in_time").notNull(),
	clock_out_time: timestamp("clock_out_time"),
	shift_status: varchar("shift_status", { length: 20 }).default("active"), // active, completed
	work_type: varchar("work_type", { length: 50 }).default("regular"), // regular, overtime
	notes: text("notes"),
	created_at: timestamp("created_at").defaultNow(),
	updated_at: timestamp("updated_at").defaultNow(),
}, (table) => ({
	staffDateIdx: index("idx_staff_attendance_staff_date").on(
		table.staff_id,
		table.date,
	),
	branchDateIdx: index("idx_staff_attendance_branch_date").on(
		table.branch_id,
		table.date,
	),
}));

export const staffAttendanceRelations = relations(
	staffAttendance,
	({ one }) => ({
		staff: one(staff, {
			fields: [staffAttendance.staff_id],
			references: [staff.id],
		}),
	}),
);

// ── Payroll ─────────────────────────────────────────────────────────────
export const payroll = pgTable("payroll", {
	id: serial("id").primaryKey(),
	staff_id: integer("staff_id")
		.references(() => staff.id)
		.notNull(),
	branch_id: integer("branch_id").references(() => branches.id),
	month: varchar("month", { length: 7 }).notNull(), // Format: YYYY-MM

	// Earnings
	base_salary: decimal("base_salary", { precision: 10, scale: 2 }).notNull(),
	overtime_pay: decimal("overtime_pay", { precision: 10, scale: 2 }).default(
		"0",
	),
	bonus: decimal("bonus", { precision: 10, scale: 2 }).default("0"),

	// Deductions
	deductions: decimal("deductions", { precision: 10, scale: 2 }).default("0"),
	advance_deduction: decimal("advance_deduction", {
		precision: 10,
		scale: 2,
	}).default("0"),

	// Totals
	net_payable: decimal("net_payable", { precision: 10, scale: 2 }).notNull(),

	status: varchar("status", { length: 50 }).default("draft"), // draft, hr_review, submitted_to_manager, returned_to_hr, manager_approved, paid, locked
	payment_date: timestamp("payment_date"),
	payment_method_id: integer("payment_method_id").references(
		() => paymentMethods.id,
	),

	notes: text("notes"),

	// Attendance & Workflow fields
	pay_type: varchar("pay_type", { length: 20 }).default("monthly"),
	working_days: integer("working_days").default(30),
	present_days: decimal("present_days", { precision: 5, scale: 2 }).default("0"),
	half_days: integer("half_days").default(0),
	paid_leave_days: decimal("paid_leave_days", { precision: 5, scale: 2 }).default("0"),
	unpaid_leave_days: decimal("unpaid_leave_days", { precision: 5, scale: 2 }).default("0"),
	absent_days: decimal("absent_days", { precision: 5, scale: 2 }).default("0"),
	overtime_hours: decimal("overtime_hours", { precision: 6, scale: 2 }).default("0"),
	system_calculated_amount: decimal("system_calculated_amount", { precision: 10, scale: 2 }),
	adjustment_amount: decimal("adjustment_amount", { precision: 10, scale: 2 }).default("0"),
	adjustment_reason: text("adjustment_reason"),
	return_reason: text("return_reason"),
	submitted_by: varchar("submitted_by", { length: 255 }),
	submitted_at: timestamp("submitted_at"),
	approved_by: varchar("approved_by", { length: 255 }),
	approved_at: timestamp("approved_at"),
	transaction_reference: varchar("transaction_reference", { length: 100 }),
	payment_proof_url: text("payment_proof_url"),
	is_locked: boolean("is_locked").default(false),

	created_at: timestamp("created_at").defaultNow(),
	updated_at: timestamp("updated_at").defaultNow(),
});

export const payrollRelations = relations(payroll, ({ one }) => ({
	staff: one(staff, {
		fields: [payroll.staff_id],
		references: [staff.id],
	}),
	paymentMethod: one(paymentMethods, {
		fields: [payroll.payment_method_id],
		references: [paymentMethods.id],
	}),
}));

// ── Loyalty History ────────────────────────────────────────────────────────
export const loyaltyHistory = pgTable("loyalty_history", {
	id: serial("id").primaryKey(),
	customer_id: integer("customer_id")
		.references(() => customers.id)
		.notNull(),
	branch_id: integer("branch_id").references(() => branches.id),
	points_change: integer("points_change").notNull(), // positive = earned, negative = redeemed
	reason: varchar("reason", { length: 255 }), // "Purchase #1234", "Redemption -50pts"
	reference_id: varchar("reference_id", { length: 100 }), // order ID or payroll ID
	created_at: timestamp("created_at").defaultNow(),
});

export const loyaltyHistoryRelations = relations(loyaltyHistory, ({ one }) => ({
	customer: one(customers, {
		fields: [loyaltyHistory.customer_id],
		references: [customers.id],
	}),
}));

// ── Campaigns (Phase 26) ──────────────────────────────────────────────────
export const campaigns = pgTable("campaigns", {
	id: serial("id").primaryKey(),
	name: varchar("name", { length: 255 }).notNull(),
	description: text("description"),
	type: varchar("type", { length: 50 }).default("discount"), // discount, announcement
	status: varchar("status", { length: 50 }).default("draft"), // draft, scheduled, active, completed
	target_segment: jsonb("target_segment"), // e.g. { "tier": "gold", "min_spent": 5000 }
	coupon_id: integer("coupon_id").references(() => coupons.id),
	channel: varchar("channel", { length: 50 }).default("in_app"), // whatsapp, sms, in_app, email
	message_template: text("message_template"),
	scheduled_at: timestamp("scheduled_at"),
	created_at: timestamp("created_at").defaultNow(),
});

export const campaignsRelations = relations(campaigns, ({ one, many }) => ({
	coupon: one(coupons, {
		fields: [campaigns.coupon_id],
		references: [coupons.id],
	}),
	audiences: many(campaignAudiences),
}));

export const campaignAudiences = pgTable("campaign_audiences", {
	id: serial("id").primaryKey(),
	campaign_id: integer("campaign_id")
		.references(() => campaigns.id)
		.notNull(),
	customer_id: integer("customer_id")
		.references(() => customers.id)
		.notNull(),
	status: varchar("status", { length: 50 }).default("pending"), // pending, sent, failed, opened
	error_log: text("error_log"),
	created_at: timestamp("created_at").defaultNow(),
});

export const campaignAudiencesRelations = relations(
	campaignAudiences,
	({ one }) => ({
		campaign: one(campaigns, {
			fields: [campaignAudiences.campaign_id],
			references: [campaigns.id],
		}),
		customer: one(customers, {
			fields: [campaignAudiences.customer_id],
			references: [customers.id],
		}),
	}),
);

// ── Product Conversions (Phase 27) ─────────────────────────────────────────
export const productConversions = pgTable("product_conversions", {
	id: serial("id").primaryKey(),
	branch_id: integer("branch_id").references(() => branches.id),
	pack_product_id: integer("pack_product_id")
		.references(() => products.id)
		.notNull(),
	loose_product_id: integer("loose_product_id")
		.references(() => products.id)
		.notNull(),
	packs_converted: integer("packs_converted").notNull(),
	loose_yielded: integer("loose_yielded").notNull(),
	converted_by: integer("converted_by").references(() => staff.id),
	created_at: timestamp("created_at").defaultNow(),
});

export const productConversionsRelations = relations(
	productConversions,
	({ one }) => ({
		packProduct: one(products, {
			fields: [productConversions.pack_product_id],
			references: [products.id],
		}),
		looseProduct: one(products, {
			fields: [productConversions.loose_product_id],
			references: [products.id],
		}),
		convertedBy: one(staff, {
			fields: [productConversions.converted_by],
			references: [staff.id],
		}),
	}),
);

export const chatSessions = pgTable("chat_sessions", {
	id: serial("id").primaryKey(),
	customer_id: integer("customer_id").references(() => customers.id),
	status: varchar("status", { length: 20 }).default("active"),
	created_at: timestamp("created_at").defaultNow(),
});
export const chatMessages = pgTable("chat_messages", {
	id: serial("id").primaryKey(),
	session_id: integer("session_id").references(() => chatSessions.id),
	sender: varchar("sender", { length: 20 }),
	content: text("content"),
	metadata: jsonb("metadata"),
	created_at: timestamp("created_at").defaultNow(),
});
export const chatSessionsRelations = relations(
	chatSessions,
	({ one, many }) => ({
		customer: one(customers, {
			fields: [chatSessions.customer_id],
			references: [customers.id],
		}),
		messages: many(chatMessages),
	}),
);
export const chatMessagesRelations = relations(chatMessages, ({ one }) => ({
	session: one(chatSessions, {
		fields: [chatMessages.session_id],
		references: [chatSessions.id],
	}),
}));

// ── Accounting (Phase 38) ──────────────────────────────────────────────────
export const accounts = pgTable("accounts", {
	id: serial("id").primaryKey(),
	branch_id: integer("branch_id").references(() => branches.id),
	account_code: varchar("account_code", { length: 20 }).unique().notNull(),
	name: varchar("name", { length: 255 }).notNull(),
	account_type: varchar("account_type", { length: 50 }).notNull(), // asset, liability, equity, revenue, expense
	balance_type: varchar("balance_type", { length: 10 }).notNull(), // debit, credit
	parent_id: integer("parent_id"), // recursive for sub-accounts
	is_group: boolean("is_group").default(false),
	created_at: timestamp("created_at").defaultNow(),
});
export const financialYears = pgTable("financial_years", {
	id: serial("id").primaryKey(),
	name: varchar("name", { length: 50 }).notNull(),
	start_date: timestamp("start_date").notNull(),
	end_date: timestamp("end_date").notNull(),
	is_closed: boolean("is_closed").default(false),
	created_at: timestamp("created_at").defaultNow(),
});
export const journalEntries = pgTable("journal_entries", {
	id: serial("id").primaryKey(),
	branch_id: integer("branch_id").references(() => branches.id),
	entry_number: varchar("entry_number", { length: 50 }).unique().notNull(),
	entry_date: timestamp("entry_date").notNull().defaultNow(),
	reference_type: varchar("reference_type", { length: 50 }),
	reference_id: integer("reference_id"),
	narration: text("narration"),
	status: varchar("status", { length: 20 }).default("posted"), // draft, posted, cancelled
	created_at: timestamp("created_at").defaultNow(),
});
export const journalEntryLines = pgTable("journal_entry_lines", {
	id: serial("id").primaryKey(),
	journal_entry_id: integer("journal_entry_id")
		.references(() => journalEntries.id)
		.notNull(),
	account_id: integer("account_id")
		.references(() => accounts.id)
		.notNull(),
	debit: decimal("debit", { precision: 15, scale: 2 }).default("0"),
	credit: decimal("credit", { precision: 15, scale: 2 }).default("0"),
	narration: text("narration"),
});
export const accountsRelations = relations(accounts, ({ one, many }) => ({
	parent: one(accounts, {
		fields: [accounts.parent_id],
		references: [accounts.id],
	}),
	children: many(accounts),
}));
export const journalEntriesRelations = relations(
	journalEntries,
	({ many }) => ({
		lines: many(journalEntryLines),
	}),
);
export const journalEntryLinesRelations = relations(
	journalEntryLines,
	({ one }) => ({
		entry: one(journalEntries, {
			fields: [journalEntryLines.journal_entry_id],
			references: [journalEntries.id],
		}),
		account: one(accounts, {
			fields: [journalEntryLines.account_id],
			references: [accounts.id],
		}),
	}),
);

export const importJobs = pgTable("import_jobs", {
	id: serial("id").primaryKey(),
	branch_id: integer("branch_id").references(() => branches.id),
	entity_type: varchar("entity_type", { length: 50 }).notNull(), // 'product', 'customer', etc.
	status: varchar("status", { length: 20 }).default("pending"), // pending, validating, importing, completed, failed
	total_rows: integer("total_rows").default(0),
	processed_rows: integer("processed_rows").default(0),
	error_count: integer("error_count").default(0),
	file_name: varchar("file_name", { length: 255 }),
	error_log: jsonb("error_log"), // array of { row: number, error: string }
	created_by: varchar("created_by", { length: 255 }),
	created_at: timestamp("created_at").defaultNow(),
	completed_at: timestamp("completed_at"),
});

// ── System Monitoring (Phase 41) ───────────────────────────────────────────────

export const systemMetrics = pgTable("system_metrics", {
	id: serial("id").primaryKey(),
	cpu_usage: decimal("cpu_usage", { precision: 5, scale: 2 }),
	memory_used_mb: integer("memory_used_mb"),
	memory_total_mb: integer("memory_total_mb"),
	db_size_mb: decimal("db_size_mb", { precision: 10, scale: 2 }),
	db_connection_count: integer("db_connection_count"),
	db_slow_query_count: integer("db_slow_query_count").default(0),
	api_requests_per_min: integer("api_requests_per_min").default(0),
	api_avg_response_ms: integer("api_avg_response_ms"),
	api_error_count: integer("api_error_count").default(0),
	notification_queue_pending: integer("notification_queue_pending").default(0),
	import_jobs_pending: integer("import_jobs_pending").default(0),
	storage_used_mb: decimal("storage_used_mb", { precision: 10, scale: 2 }),
	offline_sync_pending: integer("offline_sync_pending").default(0),
	recorded_at: timestamp("recorded_at").defaultNow().notNull(),
});

export const eventLogs = pgTable("event_logs", {
	id: serial("id").primaryKey(),
	branch_id: integer("branch_id").references(() => branches.id),
	user_id: varchar("user_id", { length: 255 }),
	severity: varchar("severity", { length: 20 }).default("info").notNull(),
	category: varchar("category", { length: 50 }).notNull(),
	event: varchar("event", { length: 255 }).notNull(),
	message: text("message"),
	metadata: jsonb("metadata"),
	duration_ms: integer("duration_ms"),
	status_code: integer("status_code"),
	ip_address: varchar("ip_address", { length: 45 }),
	user_agent: text("user_agent"),
	created_at: timestamp("created_at").defaultNow().notNull(),
});

export const loginHistory = pgTable("login_history", {
	id: serial("id").primaryKey(),
	user_id: varchar("user_id", { length: 255 }).notNull(),
	user_email: varchar("user_email", { length: 255 }),
	status: varchar("status", { length: 20 }).default("success"),
	ip_address: varchar("ip_address", { length: 45 }),
	device_type: varchar("device_type", { length: 50 }),
	browser: varchar("browser", { length: 100 }),
	os: varchar("os", { length: 100 }),
	location: varchar("location", { length: 255 }),
	failure_reason: text("failure_reason"),
	created_at: timestamp("created_at").defaultNow().notNull(),
});

export const branchHealthSnapshots = pgTable("branch_health_snapshots", {
	id: serial("id").primaryKey(),
	branch_id: integer("branch_id")
		.references(() => branches.id)
		.notNull(),
	is_online: boolean("is_online").default(true),
	last_seen_at: timestamp("last_seen_at").defaultNow(),
	pending_sync_items: integer("pending_sync_items").default(0),
	last_sync_at: timestamp("last_sync_at"),
	sync_error: text("sync_error"),
	active_devices: integer("active_devices").default(0),
	offline_devices: integer("offline_devices").default(0),
	low_stock_count: integer("low_stock_count").default(0),
	expiry_alert_count: integer("expiry_alert_count").default(0),
	recorded_at: timestamp("recorded_at").defaultNow().notNull(),
});

export const branchHealthRelations = relations(
	branchHealthSnapshots,
	({ one }) => ({
		branch: one(branches, {
			fields: [branchHealthSnapshots.branch_id],
			references: [branches.id],
		}),
	}),
);

// ── Role Permissions (Phase 43) ─────────────────────────────────────────────
// Granular domain × action grants per role name.
// Seeded on first run; editable by admin at runtime.
//
// NOTE:
// The rolePermissions table has been unified at line 460. We do not re-declare it here
// to prevent block-scoped variable redeclaration errors.

// ── Password Reset Tokens ────────────────────────────────────────────────────
export const passwordResetTokens = pgTable("password_reset_tokens", {
	id: serial("id").primaryKey(),
	user_id: text("user_id").notNull(),
	token_hash: text("token_hash").notNull().unique(), // SHA-256 of the raw token
	expires_at: timestamp("expires_at").notNull(),
	used_at: timestamp("used_at"),
	created_at: timestamp("created_at").defaultNow(),
});

// ── Audit Logs ─────────────────────────────────────────────────────────────
export const auditLogs = pgTable("audit_logs", {
	id: serial("id").primaryKey(),
	user_id: integer("user_id").references(() => staff.id),
	action: varchar("action", { length: 100 }).notNull(),
	entity_type: varchar("entity_type", { length: 100 }).notNull(),
	entity_id: integer("entity_id"),
	old_values: jsonb("old_values"),
	new_values: jsonb("new_values"),
	ip_address: varchar("ip_address", { length: 45 }),
	user_agent: text("user_agent"),
	created_at: timestamp("created_at").defaultNow(),
}, (table) => ({
	createdAtIdx: index("idx_audit_logs_created_at").on(table.created_at),
	entityIdx: index("idx_audit_logs_entity").on(table.entity_type, table.entity_id),
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
	user: one(staff, {
		fields: [auditLogs.user_id],
		references: [staff.id],
	}),
}));

// ── Plans (Super Admin) ──────────────────────────────────────────────────────
export const plans = pgTable("plans", {
	id: serial("id").primaryKey(),
	name: varchar("name", { length: 255 }).notNull(),
	description: text("description"),
	price: decimal("price", { precision: 10, scale: 2 }).notNull(),
	currency: varchar("currency", { length: 10 }).default("USD"),
	billing_cycle: varchar("billing_cycle", { length: 20 }).default("monthly"), // monthly, yearly
	max_users: integer("max_users").default(10),
	max_branches: integer("max_branches").default(1),
	features: jsonb("features").default({}),
	status: varchar("status", { length: 20 }).default("active"),
	created_at: timestamp("created_at").defaultNow(),
});

export const plansRelations = relations(plans, ({ many }) => ({
	subscriptions: many(subscriptions),
}));

// ── Subscriptions (Super Admin) ──────────────────────────────────────────────
export const subscriptions = pgTable("subscriptions", {
	id: serial("id").primaryKey(),
	company_id: integer("company_id")
		.references(() => companies.id)
		.notNull(),
	plan_id: integer("plan_id")
		.references(() => plans.id)
		.notNull(),
	status: varchar("status", { length: 20 }).default("active"), // active, past_due, canceled
	current_period_start: timestamp("current_period_start"),
	current_period_end: timestamp("current_period_end"),
	cancel_at_period_end: boolean("cancel_at_period_end").default(false),
	created_at: timestamp("created_at").defaultNow(),
});

export const subscriptionsRelations = relations(subscriptions, ({ one }) => ({
	company: one(companies, {
		fields: [subscriptions.company_id],
		references: [companies.id],
	}),
	plan: one(plans, {
		fields: [subscriptions.plan_id],
		references: [plans.id],
	}),
}));

// ── Billing Invoices (Super Admin) ───────────────────────────────────────────
export const billingInvoices = pgTable("billing_invoices", {
	id: serial("id").primaryKey(),
	company_id: integer("company_id")
		.references(() => companies.id)
		.notNull(),
	subscription_id: integer("subscription_id").references(
		() => subscriptions.id,
	),
	amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
	currency: varchar("currency", { length: 10 }).default("USD"),
	status: varchar("status", { length: 20 }).default("open"), // open, paid, void, uncollectible
	invoice_url: text("invoice_url"),
	invoice_pdf: text("invoice_pdf"),
	paid_at: timestamp("paid_at"),
	created_at: timestamp("created_at").defaultNow(),
});

export const billingInvoicesRelations = relations(
	billingInvoices,
	({ one }) => ({
		company: one(companies, {
			fields: [billingInvoices.company_id],
			references: [companies.id],
		}),
		subscription: one(subscriptions, {
			fields: [billingInvoices.subscription_id],
			references: [subscriptions.id],
		}),
	}),
);

// ── Delivery Routes ────────────────────────────────────────────────────────────────
export const deliveryRoutes = pgTable("delivery_routes", {
	id: serial("id").primaryKey(),
	name: varchar("name", { length: 100 }).notNull(),
	description: text("description"),
	branch_id: integer("branch_id").references(() => branches.id),
	estimated_distance: decimal("estimated_distance", {
		precision: 10,
		scale: 2,
	}),
	estimated_time: integer("estimated_time"), // in minutes
	priority: varchar("priority", { length: 20 }).default("normal"), // low, normal, high, urgent
	is_active: boolean("is_active").default(true),
	created_at: timestamp("created_at").defaultNow(),
	updated_at: timestamp("updated_at")
		.defaultNow()
		.$onUpdateFn(() => new Date()),
});

export const routeStops = pgTable("route_stops", {
	id: serial("id").primaryKey(),
	route_id: integer("route_id")
		.references(() => deliveryRoutes.id)
		.notNull(),
	customer_id: integer("customer_id")
		.references(() => customers.id)
		.notNull(),
	sequence: integer("sequence").notNull(),
	estimated_arrival_time: timestamp("estimated_arrival_time"),
	estimated_departure_time: timestamp("estimated_departure_time"),
	distance_from_previous: decimal("distance_from_previous", {
		precision: 10,
		scale: 2,
	}),
	notes: text("notes"),
	created_at: timestamp("created_at").defaultNow(),
}, (table) => ({
	routeIdIdx: index("idx_route_stops_route_id").on(table.route_id),
	customerIdIdx: index("idx_route_stops_customer_id").on(table.customer_id),
}));

// ── Delivery Trips ────────────────────────────────────────────────────────────────
export const deliveryTrips = pgTable("delivery_trips", {
	id: serial("id").primaryKey(),
	route_id: integer("route_id").references(() => deliveryRoutes.id),
	driver_id: varchar("driver_id", { length: 255 }).notNull(),
	vehicle_id: integer("vehicle_id"),
	status: varchar("status", { length: 20 }).default("pending"), // pending, active, completed, cancelled
	start_time: timestamp("start_time"),
	end_time: timestamp("end_time"),
	total_distance: decimal("total_distance", { precision: 10, scale: 2 }),
	expected_cash_collection: decimal("expected_cash_collection", {
		precision: 12,
		scale: 2,
	}),
	actual_cash_collection: decimal("actual_cash_collection", {
		precision: 12,
		scale: 2,
	}),
	expected_stops: integer("expected_stops"),
	completed_stops: integer("completed_stops"),
	loader_id: varchar("loader_id", { length: 255 }),
	released_at: timestamp("released_at"),
	released_by_id: varchar("released_by_id", { length: 255 }),
	loaded_at: timestamp("loaded_at"),
	loaded_by_id: varchar("loaded_by_id", { length: 255 }),
	dispatched_at: timestamp("dispatched_at"),
	dispatched_by_id: varchar("dispatched_by_id", { length: 255 }),
	created_at: timestamp("created_at").defaultNow(),
	updated_at: timestamp("updated_at")
		.defaultNow()
		.$onUpdateFn(() => new Date()),
}, (table) => ({
	driverStatusIdx: index("idx_delivery_trips_driver_status").on(
		table.driver_id,
		table.status,
	),
	routeIdIdx: index("idx_delivery_trips_route_id").on(table.route_id),
	statusIdx: index("idx_delivery_trips_status").on(table.status),
}));

export const deliveryStops = pgTable("delivery_stops", {
	id: serial("id").primaryKey(),
	trip_id: integer("trip_id")
		.references(() => deliveryTrips.id)
		.notNull(),
	order_id: integer("order_id").references(() => orders.id),
	customer_id: integer("customer_id")
		.references(() => customers.id)
		.notNull(),
	sequence: integer("sequence").notNull(),
	status: varchar("status", { length: 50 }).default("pending"), // pending, delivered, returned, failed
	comments: text("comments"),
	created_at: timestamp("created_at").defaultNow(),
	resolved_at: timestamp("resolved_at"),
}, (table) => ({
	tripStatusIdx: index("idx_delivery_stops_trip_status").on(
		table.trip_id,
		table.status,
	),
	customerIdIdx: index("idx_delivery_stops_customer_id").on(table.customer_id),
	orderIdIdx: index("idx_delivery_stops_order_id").on(table.order_id),
}));

export const tripStops = pgTable("trip_stops", {
	id: serial("id").primaryKey(),
	trip_id: integer("trip_id")
		.references(() => deliveryTrips.id)
		.notNull(),
	customer_id: integer("customer_id")
		.references(() => customers.id)
		.notNull(),
	sequence: integer("sequence").notNull(),
	status: varchar("status", { length: 50 }).default("pending"), // pending, approved, rejected
	comments: text("comments"),
	arrival_time: timestamp("arrival_time"),
	departure_time: timestamp("departure_time"),
	created_at: timestamp("created_at").defaultNow(),
	resolved_at: timestamp("resolved_at"),
}, (table) => ({
	tripStatusIdx: index("idx_trip_stops_trip_status").on(
		table.trip_id,
		table.status,
	),
	customerIdIdx: index("idx_trip_stops_customer_id").on(table.customer_id),
}));

// ── Approvals ─────────────────────────────────────────────────────────────────
export const approvals = pgTable("approvals", {
	id: serial("id").primaryKey(),
	reference_type: varchar("reference_type", { length: 100 }).notNull(), // e.g. 'discount', 'return', 'stock_adjustment'
	reference_id: integer("reference_id").notNull(),
	requested_by: integer("requested_by")
		.references(() => staff.id)
		.notNull(),
	approved_by: integer("approved_by").references(() => staff.id),
	status: varchar("status", { length: 50 }).default("pending"), // pending, approved, rejected
	comments: text("comments"),
	created_at: timestamp("created_at").defaultNow(),
	resolved_at: timestamp("resolved_at"),
}, (table) => ({
	statusIdx: index("idx_approvals_status").on(table.status),
	requestedByIdx: index("idx_approvals_requested_by").on(table.requested_by),
	refTypeStatusIdx: index("idx_approvals_ref_type_status").on(table.reference_type, table.status),
}));

export const approvalsRelations = relations(approvals, ({ one }) => ({
	requestedBy: one(staff, {
		fields: [approvals.requested_by],
		references: [staff.id],
	}),
	approvedBy: one(staff, {
		fields: [approvals.approved_by],
		references: [staff.id],
	}),
}));

// ── Promotion Schemes ─────────────────────────────────────────────────────────
export const promotionSchemes = pgTable("promotion_schemes", {
	id: serial("id").primaryKey(),
	name: varchar("name", { length: 255 }).notNull(),
	type: varchar("type", { length: 50 }).notNull(), // BOGO, flat_discount, category_discount, free_gift
	rules_json: jsonb("rules_json").default({}),
	start_date: timestamp("start_date"),
	end_date: timestamp("end_date"),
	is_active: boolean("is_active").default(true),
	created_at: timestamp("created_at").defaultNow(),
});

// ══ Auditor Role (internal control / verification) ══════════════════════════

// ── UPC Tasks — generate/verify work queue with a strict status machine ───────
export const upcTasks = pgTable(
	"upc_tasks",
	{
		id: serial("id").primaryKey(),
		product_id: integer("product_id")
			.references(() => products.id)
			.notNull(),
		branch_id: integer("branch_id").references(() => branches.id),
		task_type: varchar("task_type", { length: 20 }).notNull(), // generate, verify
		// PENDING, ASSIGNED, IN_PROGRESS, COMPLETED, VERIFICATION_REQUIRED, VERIFIED, REJECTED, OVERDUE, CANCELLED
		status: varchar("status", { length: 30 }).notNull().default("PENDING"),
		assigned_to: integer("assigned_to").references(() => staff.id),
		created_by: integer("created_by").references(() => staff.id),
		verified_by: integer("verified_by").references(() => staff.id),
		upc_value: varchar("upc_value", { length: 64 }),
		upc_source: varchar("upc_source", { length: 20 }), // internal, external
		priority: varchar("priority", { length: 20 }).default("MEDIUM"), // LOW, MEDIUM, HIGH, URGENT
		instructions: text("instructions"),
		due_at: timestamp("due_at"),
		notes: text("notes"),
		created_at: timestamp("created_at").defaultNow(),
		updated_at: timestamp("updated_at").defaultNow(),
		completed_at: timestamp("completed_at"),
		verified_at: timestamp("verified_at"),
	},
	(t) => ({
		idx_upc_tasks_product: index("idx_upc_tasks_product").on(t.product_id),
		idx_upc_tasks_status: index("idx_upc_tasks_status").on(t.status),
	}),
);

export const upcTasksRelations = relations(upcTasks, ({ one }) => ({
	product: one(products, {
		fields: [upcTasks.product_id],
		references: [products.id],
	}),
	assignedTo: one(staff, {
		fields: [upcTasks.assigned_to],
		references: [staff.id],
	}),
}));

// AUDITOR_TABLES_PLACEHOLDER

// ── Audit Findings — severity + status state machine; cannot-approve-own ──────
export const auditFindings = pgTable(
	"audit_findings",
	{
		id: serial("id").primaryKey(),
		branch_id: integer("branch_id").references(() => branches.id),
		// receiving, upc, placement, inventory, price, route, discrepancy
		finding_type: varchar("finding_type", { length: 20 }).notNull(),
		severity: varchar("severity", { length: 10 }).notNull().default("MEDIUM"), // LOW, MEDIUM, HIGH, CRITICAL
		// OPEN, UNDER_REVIEW, CORRECTIVE_ACTION_REQUIRED, RESOLVED, VERIFIED, CLOSED
		status: varchar("status", { length: 30 }).notNull().default("OPEN"),
		title: varchar("title", { length: 255 }).notNull(),
		description: text("description"),
		reference_type: varchar("reference_type", { length: 50 }),
		reference_id: integer("reference_id"),
		raised_by: integer("raised_by").references(() => staff.id),
		assigned_to: integer("assigned_to").references(() => staff.id),
		resolved_by: integer("resolved_by").references(() => staff.id),
		created_at: timestamp("created_at").defaultNow(),
		updated_at: timestamp("updated_at").defaultNow(),
		resolved_at: timestamp("resolved_at"),
	},
	(t) => ({
		idx_audit_findings_status: index("idx_audit_findings_status").on(t.status),
		idx_audit_findings_type: index("idx_audit_findings_type").on(
			t.finding_type,
		),
	}),
);

export const auditFindingsRelations = relations(
	auditFindings,
	({ one, many }) => ({
		raisedBy: one(staff, {
			fields: [auditFindings.raised_by],
			references: [staff.id],
			relationName: "finding_raised_by",
		}),
		correctiveActions: many(correctiveActions),
	}),
);

// ── Corrective Actions — remediation attached to a finding ────────────────────
export const correctiveActions = pgTable("corrective_actions", {
	id: serial("id").primaryKey(),
	finding_id: integer("finding_id")
		.references(() => auditFindings.id)
		.notNull(),
	description: text("description").notNull(),
	status: varchar("status", { length: 20 }).notNull().default("PENDING"), // PENDING, IN_PROGRESS, COMPLETED, OVERDUE
	assigned_to: integer("assigned_to").references(() => staff.id),
	completed_by: integer("completed_by").references(() => staff.id),
	due_at: timestamp("due_at"),
	completed_at: timestamp("completed_at"),
	created_at: timestamp("created_at").defaultNow(),
});

export const correctiveActionsRelations = relations(
	correctiveActions,
	({ one }) => ({
		finding: one(auditFindings, {
			fields: [correctiveActions.finding_id],
			references: [auditFindings.id],
		}),
	}),
);

// ── Price Change History — append-only log of every product price change ──────
export const priceChangeHistory = pgTable(
	"price_change_history",
	{
		id: serial("id").primaryKey(),
		product_id: integer("product_id")
			.references(() => products.id)
			.notNull(),
		// base_selling_price, base_procurement_price, price
		price_field: varchar("price_field", { length: 40 }).notNull(),
		old_price: decimal("old_price", { precision: 10, scale: 2 }),
		new_price: decimal("new_price", { precision: 10, scale: 2 }),
		changed_by: integer("changed_by").references(() => staff.id),
		changed_by_uid: varchar("changed_by_uid", { length: 255 }),
		reason: text("reason"),
		approval_ref: varchar("approval_ref", { length: 100 }),
		source: varchar("source", { length: 50 }), // manual, import, pos, api
		created_at: timestamp("created_at").defaultNow(),
	},
	(t) => ({
		idx_price_hist_product: index("idx_price_hist_product").on(t.product_id),
	}),
);

export const priceChangeHistoryRelations = relations(
	priceChangeHistory,
	({ one }) => ({
		product: one(products, {
			fields: [priceChangeHistory.product_id],
			references: [products.id],
		}),
	}),
);

// ── Receiving Inspections — auditor review of a GRN line (expected vs received)
export const receivingInspections = pgTable(
	"receiving_inspections",
	{
		id: serial("id").primaryKey(),
		purchase_id: integer("purchase_id").references(() => purchases.id),
		product_id: integer("product_id")
			.references(() => products.id)
			.notNull(),
		branch_id: integer("branch_id").references(() => branches.id),
		expected_qty: decimal("expected_qty", { precision: 10, scale: 3 }).$type<
			number | string
		>(),
		received_qty: decimal("received_qty", { precision: 10, scale: 3 }).$type<
			number | string
		>(),
		condition: varchar("condition", { length: 20 }), // good, damaged, mismatch
		upc_status: varchar("upc_status", { length: 20 }), // present, missing, invalid
		status: varchar("status", { length: 20 }).notNull().default("PENDING"), // PENDING, VERIFIED, DISCREPANCY
		inspected_by: integer("inspected_by").references(() => staff.id),
		notes: text("notes"),
		created_at: timestamp("created_at").defaultNow(),
		verified_at: timestamp("verified_at"),
	},
	(t) => ({
		idx_recv_insp_status: index("idx_recv_insp_status").on(t.status),
	}),
);

export const receivingInspectionsRelations = relations(
	receivingInspections,
	({ one }) => ({
		purchase: one(purchases, {
			fields: [receivingInspections.purchase_id],
			references: [purchases.id],
		}),
		product: one(products, {
			fields: [receivingInspections.product_id],
			references: [products.id],
		}),
	}),
);

// ── Placement Verifications — put-away placement workflow states ──────────────
export const placementVerifications = pgTable(
	"placement_verifications",
	{
		id: serial("id").primaryKey(),
		product_id: integer("product_id")
			.references(() => products.id)
			.notNull(),
		batch_id: integer("batch_id").references(() => productBatches.id),
		location_id: integer("location_id").references(() => branchLocations.id),
		branch_id: integer("branch_id").references(() => branches.id),
		// AWAITING_PLACEMENT, PLACED, VERIFICATION_REQUIRED, VERIFIED, PLACEMENT_EXCEPTION
		status: varchar("status", { length: 30 })
			.notNull()
			.default("AWAITING_PLACEMENT"),
		placed_by: integer("placed_by").references(() => staff.id),
		verified_by: integer("verified_by").references(() => staff.id),
		notes: text("notes"),
		created_at: timestamp("created_at").defaultNow(),
		verified_at: timestamp("verified_at"),
	},
	(t) => ({
		idx_placement_status: index("idx_placement_status").on(t.status),
	}),
);

export const placementVerificationsRelations = relations(
	placementVerifications,
	({ one }) => ({
		product: one(products, {
			fields: [placementVerifications.product_id],
			references: [products.id],
		}),
		location: one(branchLocations, {
			fields: [placementVerifications.location_id],
			references: [branchLocations.id],
		}),
	}),
);

// Enhanced attendance (GPS-geofenced check-in/out, breaks, devices, geofences,
// settings). Its status enum is renamed to avoid the hrms `attendance_status`
// collision — see schema/attendance-enhanced.ts.
export * from "./schema/attendance-enhanced";
// ── Duplicate Picking Relations Removed ────────────────────────────--
export * from "./schema/delivery";
export * from "./schema/finance";
export * from "./schema/hrms";
export * from "./schema/salary";
export * from "./schema/procurement";
export * from "./schema/van-stock";
export * from "./schema/putaway";

// ── Product Quantity Slab Pricing (Volume / Tiered Pricing) ───────────────
export const productSlabPricing = pgTable(
	"product_slab_pricing",
	{
		id: serial("id").primaryKey(),
		product_id: integer("product_id")
			.references(() => products.id, { onDelete: "cascade" })
			.notNull(),
		min_quantity: decimal("min_quantity", { precision: 10, scale: 3 })
			.$type<number | string>()
			.notNull(),
		max_quantity: decimal("max_quantity", { precision: 10, scale: 3 })
			.$type<number | string | null>(),
		unit_price: decimal("unit_price", { precision: 10, scale: 2 })
			.$type<number | string>()
			.notNull(),
		start_date: varchar("start_date", { length: 20 }), // YYYY-MM-DD
		end_date: varchar("end_date", { length: 20 }), // YYYY-MM-DD (valid until date in calendar)
		is_active: boolean("is_active").default(true).notNull(),
		created_at: timestamp("created_at").defaultNow(),
		updated_at: timestamp("updated_at")
			.defaultNow()
			.$onUpdateFn(() => new Date()),
	},
	(table) => ({
		productIdIdx: index("idx_product_slab_product_id").on(table.product_id),
		activeIdx: index("idx_product_slab_active").on(table.is_active),
		endDateIdx: index("idx_product_slab_end_date").on(table.end_date),
	}),
);

// ── Daily Branch Metrics Rollup (Pre-computed O(1) Dashboard Summaries) ──────
export const dailyBranchMetrics = pgTable(
	"daily_branch_metrics",
	{
		id: serial("id").primaryKey(),
		branch_id: integer("branch_id")
			.references(() => branches.id, { onDelete: "cascade" })
			.notNull(),
		metric_date: varchar("metric_date", { length: 10 }).notNull(), // YYYY-MM-DD
		total_orders: integer("total_orders").notNull().default(0),
		completed_orders: integer("completed_orders").notNull().default(0),
		cancelled_orders: integer("cancelled_orders").notNull().default(0),
		total_revenue: decimal("total_revenue", { precision: 14, scale: 2 })
			.notNull()
			.default("0"),
		total_discount: decimal("total_discount", { precision: 14, scale: 2 })
			.notNull()
			.default("0"),
		total_tax: decimal("total_tax", { precision: 14, scale: 2 })
			.notNull()
			.default("0"),
		updated_at: timestamp("updated_at")
			.defaultNow()
			.$onUpdateFn(() => new Date()),
	},
	(table) => ({
		branchDateUniq: uniqueIndex("uniq_daily_branch_metrics_branch_date").on(
			table.branch_id,
			table.metric_date,
		),
		metricDateIdx: index("idx_daily_branch_metrics_date").on(table.metric_date),
	}),
);


export const productSlabPricingRelations = relations(
	productSlabPricing,
	({ one }) => ({
		product: one(products, {
			fields: [productSlabPricing.product_id],
			references: [products.id],
		}),
	}),
);

export * from "./schema/instagram-marketing";
