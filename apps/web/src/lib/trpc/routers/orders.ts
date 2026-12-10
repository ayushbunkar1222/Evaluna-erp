import {
	auditLogs,
	branchInventory,
	customerLedger,
	customers,
	deliveryRoutes,
	deliveryStops,
	deliveryTrips,
	eWayBills,
	loyaltyHistory,
	notifications,
	orderAudits,
	orderItems,
	orders,
	packLists,
	paymentMethods,
	pendingSync,
	pickListItems,
	pickLists,
	products,
	proofOfDeliveries,
	routeStops,
	salesReturnItems,
	salesReturns,
	staff,
	stockLedger,
	transactions,
	tripStops,
} from "@evaluna/db/schema";
import { TRPCError } from "@trpc/server";
import {
	and,
	count,
	desc,
	eq,
	gte,
	ilike,
	inArray,
	isNotNull,
	lte,
	ne,
	notInArray,
	or,
	sql,
} from "drizzle-orm";
import { z } from "zod/v4";
import { db } from "@/lib/db";
import {
	ensurePickingExceptionsTable,
	ensureProductImageColumns,
} from "@/lib/product-schema-ensure";
import {
	adjustStockForOrderQuantityChange,
	deductStockForOrder,
	restoreStockForOrder,
} from "@/lib/inventory/inventory-service";
import { notifyOrderCreated } from "@/lib/notification-service";
import { protectedProcedure, roleProcedure, router } from "../init";
import { normalizeDateInput } from "@/lib/utils";

const orderWithCustomerSchema = z.object({
	id: z.number(),
	customer_id: z.number().nullable(),
	total_amount: z.string(),
	status: z.string().nullable(),
	driver_id: z.number().nullable().optional(),
	finance_status: z.string().nullable().optional(),
	user_uid: z.string(),
	created_at: z.coerce.date().nullable(),
	customer: z
		.object({
			id: z.number().optional(),
			name: z.string(),
			phone: z.string().nullable().optional(),
			address: z.string().nullable().optional(),
		})
		.nullable(),
	route: z
		.object({
			id: z.number(),
			name: z.string(),
		})
		.nullable()
		.optional(),
});

const salesDashboardSummarySchema = z.object({
	todaySales: z.number(),
	dailyGoal: z.number(),
	progress: z.number(),
	recentOrders: z.array(
		z.object({
			id: z.number(),
			total_amount: z.string(),
			status: z.string().nullable(),
			created_at: z.coerce.date().nullable(),
			customer: z
				.object({
					name: z.string(),
				})
				.nullable(),
		}),
	),
});

const orderDetailSchema = z
	.object({
		id: z.coerce.number(),
		customer_id: z.coerce.number().nullable().optional(),
		total_amount: z.coerce.string(),
		status: z.string().nullable().optional(),
		finance_status: z.string().nullable().optional(),
		discount_amount: z.coerce.string().nullable().optional(),
		discount_reason: z.string().nullable().optional(),
		other_charges: z.coerce.string().nullable().optional(),
		other_charges_reason: z.string().nullable().optional(),
		cgst_amount: z.coerce.string().nullable().optional(),
		sgst_amount: z.coerce.string().nullable().optional(),
		igst_amount: z.coerce.string().nullable().optional(),
		notes: z.string().nullable().optional(),
		user_uid: z.string().nullable().optional(),
		created_at: z.coerce.date().nullable().optional(),
		original_items: z.any().nullable().optional(),
		previous_balance_adjustment: z.coerce.string().nullable().optional(),
		adjustment_details: z.any().nullable().optional(),
		customer: z
			.object({
				id: z.coerce.number().optional(),
				name: z.string().nullable().optional(),
				phone: z.string().nullable().optional(),
				address: z.string().nullable().optional(),
				customer_code: z.string().nullable().optional(),
			})
			.nullable()
			.optional(),
		driver: z
			.object({
				id: z.number().optional(),
				name: z.string().optional(),
				phone: z.string().nullable().optional(),
				email: z.string().nullable().optional(),
			})
			.nullable()
			.optional(),
		route: z
			.object({
				id: z.number(),
				name: z.string(),
				code: z.string().nullable().optional(),
			})
			.nullable()
			.optional(),
		orderItems: z.array(
			z.object({
				id: z.coerce.number(),
				product_id: z.coerce.number().nullable(),
				quantity: z.coerce.number(),
				original_quantity: z.coerce.number().nullable().optional(),
				picked_quantity: z.coerce.number().nullable().optional(),
				price: z.coerce.string(),
				product: z
					.object({
						name: z.string().nullable().optional(),
						category: z.string().nullable().optional(),
						sku: z.string().nullable().optional(),
						unit: z.string().nullable().optional(),
					})
					.nullable()
					.optional(),
			}),
		),
		pickingExceptions: z.array(z.any()).nullable().optional(),
		deliveryHandover: z.any().nullable().optional(),
		audits: z.any().nullable().optional(),
	})
	.passthrough();

export const ordersRouter = router({
	get: roleProcedure([
		"admin",
		"manager",
		"auditor",
		"sales_person",
		"salesperson",
		"sales",
		"biller",
		"cashier",
	])
		.meta({
			openapi: {
				method: "GET",
				path: "/orders/{id}",
				tags: ["Orders"],
				summary: "Get order details",
			},
		})
		.input(z.object({ id: z.number() }))
		.output(orderDetailSchema.nullable())
		.query(async ({ ctx, input }) => {
			await ensureProductImageColumns(db);
			await ensurePickingExceptionsTable(db);

			const result = await db.query.orders.findFirst({
				where: eq(orders.id, input.id),
				with: {
					customer: {
						columns: {
							id: true,
							name: true,
							phone: true,
							address: true,
							customer_code: true,
						},
					},
					orderItems: {
						with: {
							product: {
								columns: {
									name: true,
									category: true,
									sku: true,
									unit: true,
								},
							},
						},
					},
				},
			});

			if (!result) return null;

			// Fetch picking exceptions safely so missing table never crashes orders.get
			let pickingExceptionsList: any[] = [];
			try {
				const { pickingExceptions } = require("@evaluna/db/schema");
				pickingExceptionsList = await db.query.pickingExceptions.findMany({
					where: eq(pickingExceptions.order_id, input.id),
					with: {
						product: {
							columns: {
								name: true,
								sku: true,
							},
						},
					},
				});
			} catch (e) {
				pickingExceptionsList = [];
			}

			let route: any = null;
			let assignedDriver: any = null;
			let activeTripStop: any = null;

			// Check if this customer / order is part of an active delivery trip
			if (result.customer_id) {
				try {
					const [ts] = await db
						.select({
							stopId: tripStops.id,
							tripId: tripStops.trip_id,
							stopStatus: tripStops.status,
							routeId: deliveryTrips.route_id,
							driverId: deliveryTrips.driver_id,
							tripStatus: deliveryTrips.status,
						})
						.from(tripStops)
						.innerJoin(deliveryTrips, eq(tripStops.trip_id, deliveryTrips.id))
						.where(
							and(
								eq(tripStops.customer_id, result.customer_id),
								ne(deliveryTrips.status, "cancelled"),
							),
						)
						.orderBy(desc(tripStops.created_at))
						.limit(1);

					if (ts) {
						activeTripStop = ts;
						if (ts.routeId) {
							const r = await db.query.deliveryRoutes.findFirst({
								where: eq(deliveryRoutes.id, ts.routeId),
							});
							if (r) {
								route = { id: r.id, name: r.name, code: r.code };
							}
						}
						if (ts.driverId) {
							const dId = Number(ts.driverId);
							if (!isNaN(dId)) {
								assignedDriver = await db.query.staff.findFirst({
									where: eq(staff.id, dId),
								});
							}
						}
					}
				} catch (e) {}
			}

			// Fallback: If no active trip route, check master customer route assignment
			if (!route && result.customer_id) {
				try {
					const [rs] = await db
						.select()
						.from(routeStops)
						.where(eq(routeStops.customer_id, result.customer_id))
						.limit(1);

					if (rs && rs.route_id) {
						const r = await db.query.deliveryRoutes.findFirst({
							where: eq(deliveryRoutes.id, rs.route_id),
						});
						if (r) {
							route = { id: r.id, name: r.name, code: r.code };
						}
					}
				} catch (e) {}
			}

			// Fallback for driver directly attached to order
			if (!assignedDriver && result.driver_id) {
				try {
					assignedDriver = await db.query.staff.findFirst({
						where: eq(staff.id, result.driver_id),
					});
				} catch (e) {}
			}

			// Fetch Proof of Delivery & Delivery Handover Details
			let deliveryHandover: any = null;
			try {
				const [pod] = await db
					.select()
					.from(proofOfDeliveries)
					.where(eq(proofOfDeliveries.order_id, input.id))
					.orderBy(desc(proofOfDeliveries.created_at))
					.limit(1);

				const txns = await db.query.transactions.findMany({
					where: eq(transactions.order_id, input.id),
					orderBy: [desc(transactions.created_at)],
				});

				// ONLY create deliveryHandover if POD actually exists OR order status is completed
				if (pod || result.status === "completed") {
					let parsedNotes = pod?.notes || result.notes || "";
					let parsedReturns: any[] = [];
					let parsedDeliveredItems: any[] = [];
					let cashAmount = 0;
					let onlineAmount = 0;
					let driverDiscountAmount = 0;
					let driverDiscountReason = "";
					let driverExtraCharges = 0;
					let driverExtraChargesReason = "";

					if (pod?.notes) {
						try {
							const p = JSON.parse(pod.notes);
							parsedNotes = p.deliveryNotes || "";
							if (Array.isArray(p.returns) && p.returns.length > 0) {
								parsedReturns = p.returns;
							}
							if (
								Array.isArray(p.deliveredItems) &&
								p.deliveredItems.length > 0
							) {
								parsedDeliveredItems = p.deliveredItems;
							}
							if (p.cashAmount) cashAmount = Number(p.cashAmount);
							if (p.onlineAmount) onlineAmount = Number(p.onlineAmount);
							if (p.discountAmount !== undefined)
								driverDiscountAmount = Number(p.discountAmount);
							if (p.discountReason)
								driverDiscountReason = String(p.discountReason);
							if (p.extraCharges !== undefined)
								driverExtraCharges = Number(p.extraCharges);
							if (p.extraChargesReason)
								driverExtraChargesReason = String(p.extraChargesReason);
						} catch {
							parsedNotes = pod.notes;
						}
					}

					// Fallback: If legacy POD notes JSON has no deliveredItems, construct from orderItems or original_items
					if (parsedDeliveredItems.length === 0) {
						if (result.orderItems && result.orderItems.length > 0) {
							parsedDeliveredItems = result.orderItems.map((oi: any) => ({
								id: oi.id,
								name: oi.product?.name || `Item #${oi.product_id}`,
								qty: oi.quantity,
								price: Number(oi.price || 0),
							}));
						} else if (
							Array.isArray(result.original_items) &&
							result.original_items.length > 0
						) {
							parsedDeliveredItems = result.original_items.map((oi: any) => ({
								id: oi.id || Math.random(),
								name:
									oi.name ||
									oi.product?.name ||
									`Item #${oi.id || oi.product_id}`,
								qty: Number(oi.quantity || 1),
								price: Number(oi.price || 0),
							}));
						}
					}

					// Also check tripCollections for actual driver cash & online split
					let tripCols: any[] = [];
					if (result.customer_id) {
						try {
							tripCols = await db.query.tripCollections.findMany({
								where: eq(tripCollections.customer_id, result.customer_id),
								orderBy: [desc(tripCollections.collected_at)],
							});
						} catch (e) {}
					}

					if (tripCols.length > 0) {
						let tcCash = 0;
						let tcOnline = 0;
						for (const tc of tripCols) {
							const amt = Number(tc.amount || 0);
							const meth = (tc.payment_method || "").toLowerCase();
							if (meth.includes("cash")) {
								tcCash += amt;
							} else {
								tcOnline += amt;
							}
						}
						if (tcCash > 0 || tcOnline > 0) {
							cashAmount = tcCash;
							onlineAmount = tcOnline;
						}
					}

					// Fallback to transactions if amounts not parsed
					if (cashAmount === 0 && onlineAmount === 0 && txns.length > 0) {
						for (const t of txns) {
							const amt = Number(t.amount || 0);
							if (
								t.reference_type === "driver_cash_collection" ||
								t.description?.toLowerCase().includes("cash")
							) {
								cashAmount += amt;
							} else {
								onlineAmount += amt;
							}
						}
					}

					deliveryHandover = {
						deliveredAt:
							pod?.delivered_at ||
							pod?.created_at ||
							(result.status === "completed" ? result.updated_at : null),
						deliveryStatus:
							pod?.delivery_status ||
							(result.status === "completed" ? "delivered" : "pending"),
						driverName: assignedDriver?.name || null,
						driverEmail: assignedDriver?.email || null,
						driverPhone: assignedDriver?.phone || null,
						deliveryNotes: parsedNotes,
						returnedItems: parsedReturns,
						deliveredItems: parsedDeliveredItems,
						cashCollected: cashAmount,
						onlineCollected: onlineAmount,
						totalCollected:
							cashAmount + onlineAmount > 0
								? cashAmount + onlineAmount
								: Number(result.total_amount || 0),
						driverDiscountAmount,
						driverDiscountReason,
						driverExtraCharges,
						driverExtraChargesReason,
						transactions: txns.map((t) => ({
							id: t.id,
							amount: Number(t.amount || 0),
							type: t.reference_type || t.category || "Payment",
							status: t.status,
							date: t.created_at
								? new Date(t.created_at).toLocaleString()
								: "—",
						})),
					};
				}
			} catch (e) {
				console.warn("[orders.get] POD fetch fallback:", e);
			}

			// Fetch order audits history
			let audits: any[] = [];
			try {
				audits = await db.query.orderAudits.findMany({
					where: eq(orderAudits.order_id, input.id),
					orderBy: [desc(orderAudits.created_at)],
				});
			} catch (e) {}

			return {
				...result,
				driver: assignedDriver
					? {
							id: assignedDriver.id,
							name: assignedDriver.name,
							phone: assignedDriver.phone,
							email: assignedDriver.email,
						}
					: null,
				route,
				pickingExceptions: pickingExceptionsList,
				deliveryHandover,
				audits,
			};
		}),

	getDashboardSummary: roleProcedure([
		"admin",
		"manager",
		"auditor",
		"sales_person",
		"salesperson",
		"sales",
	])
		.meta({
			openapi: {
				method: "GET",
				path: "/orders/dashboard-summary",
				tags: ["Orders"],
				summary: "Get lightweight sales dashboard summary",
			},
		})
		.input(z.void())
		.output(salesDashboardSummarySchema)
		.query(async ({ ctx }) => {
			const branchId = ctx.user?.branchId ?? null;
			const privilegedRoles = [
				"admin",
				"super_admin",
				"manager",
				"finance",
				"warehouse_manager",
				"accountant",
				"sales_person",
				"salesperson",
				"sales",
				"biller",
				"cashier",
				"auditor",
				"picker",
				"packer",
				"loader",
				"checker",
				"driver",
			];
			const isPrivileged =
				ctx.user?.isSuperadmin ||
				Boolean(ctx.user?.role && privilegedRoles.includes(ctx.user.role)) ||
				!ctx.user?.role;

			const baseScope = branchId
				? isPrivileged
					? eq(orders.branch_id, branchId)
					: and(
							eq(orders.branch_id, branchId),
							eq(orders.user_uid, ctx.user?.id),
						)
				: isPrivileged
					? undefined
					: eq(orders.user_uid, ctx.user?.id);

			const todayIstStr = new Date().toLocaleDateString("en-CA", {
				timeZone: "Asia/Kolkata",
			});

			// Fetch individual staff monthly sales target in parallel with sales queries
			let dailyGoal = 50000;
			const staffTargetPromise = ctx.user?.email
				? db
						.select({ monthly_sales_target: staff.monthly_sales_target })
						.from(staff)
						.where(eq(staff.email, ctx.user.email))
						.limit(1)
						.catch((err) => {
							console.error("Failed to fetch staff sales target:", err);
							return [];
						})
				: Promise.resolve([]);

			const [[salesAgg], recentOrdersList, staffRows] = await Promise.all([
				db
					.select({
						todayTotal: sql<string>`coalesce(sum(${orders.total_amount}), 0)`,
					})
					.from(orders)
					.where(
						and(
							baseScope,
							ne(orders.status, "cancelled"),
							sql`(((${orders.created_at} AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date = ${todayIstStr}::date)`,
						),
					),
				db.query.orders.findMany({
					where: baseScope,
					orderBy: [desc(orders.created_at), desc(orders.id)],
					limit: 30,
					columns: {
						id: true,
						total_amount: true,
						status: true,
						created_at: true,
					},
					with: {
						customer: {
							columns: {
								name: true,
							},
						},
					},
				}),
				staffTargetPromise,
			]);

			const staffRecord = staffRows[0];
			if (staffRecord?.monthly_sales_target) {
				const monthlyTarget = Number(staffRecord.monthly_sales_target);
				if (monthlyTarget > 0) {
					dailyGoal = Math.round(monthlyTarget / 30);
				}
			}

			const todaySales = Number(salesAgg?.todayTotal) || 0;
			const progress = Math.min(
				Math.round((todaySales / dailyGoal) * 100),
				100,
			);

			return {
				todaySales,
				dailyGoal,
				progress,
				recentOrders: recentOrdersList,
			};
		}),

	list: roleProcedure([
		"admin",
		"manager",
		"auditor",
		"sales_person",
		"salesperson",
		"sales",
		"biller",
		"cashier",
	])
		.meta({
			openapi: {
				method: "GET",
				path: "/orders",
				tags: ["Orders"],
				summary: "List all orders",
			},
		})
		.input(
			z
				.object({
					page: z.number().int().min(1).optional(),
					limit: z.number().int().min(1).max(500).optional(),
					search: z.string().optional(),
					status: z.string().optional(),
					startDate: z.string().optional(),
					endDate: z.string().optional(),
					dateFrom: z.string().optional(),
					dateTo: z.string().optional(),
				})
				.optional(),
		)
		.output(z.array(orderWithCustomerSchema))
		.query(async ({ ctx, input }) => {
			const branchId = ctx.user?.branchId ?? null;
			const privilegedRoles = [
				"admin",
				"super_admin",
				"manager",
				"finance",
				"warehouse_manager",
				"accountant",
				"sales_person",
				"salesperson",
				"sales",
				"biller",
				"cashier",
				"auditor",
				"picker",
				"packer",
				"loader",
				"checker",
				"driver",
			];
			const isPrivileged =
				ctx.user?.isSuperadmin ||
				Boolean(ctx.user?.role && privilegedRoles.includes(ctx.user.role)) ||
				!ctx.user?.role;

			const baseScope = branchId
				? isPrivileged
					? eq(orders.branch_id, branchId)
					: and(
							eq(orders.branch_id, branchId),
							eq(orders.user_uid, ctx.user?.id),
						)
				: isPrivileged
					? undefined
					: eq(orders.user_uid, ctx.user?.id);

			const {
				page = 1,
				limit = 25,
				search,
				status,
				startDate,
				endDate,
				dateFrom,
				dateTo,
			} = input || {};
			const conditions = [];
			if (baseScope) conditions.push(baseScope);

			// Server-side date range / single date filter strictly in Indian Standard Time (IST)
			const fromDateStr = startDate || dateFrom;
			const toDateStr = endDate || dateTo;
			const normStart = fromDateStr ? normalizeDateInput(fromDateStr) : null;
			const normEnd = toDateStr ? normalizeDateInput(toDateStr) : null;

			if (normStart) {
				conditions.push(
					sql`(((${orders.created_at} AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date >= ${normStart}::date)`,
				);
			}
			if (normEnd) {
				conditions.push(
					sql`(((${orders.created_at} AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date <= ${normEnd}::date)`,
				);
			}

			// Server-side status filter
			if (status && status !== "all") {
				if (status === "confirmed") {
					conditions.push(
						inArray(orders.status, [
							"confirmed",
							"billed",
							"ready_for_dispatch",
							"in_transit",
						]),
					);
				} else if (status === "pending_review") {
					conditions.push(
						inArray(orders.status, [
							"pending",
							"pending_review",
							"under_review",
						]),
					);
				} else if (status === "completed") {
					conditions.push(inArray(orders.status, ["completed", "delivered"]));
				} else if (status === "cancelled") {
					conditions.push(eq(orders.status, "cancelled"));
				} else {
					conditions.push(eq(orders.status, status));
				}
			}

			// Server-side search filter (order ID or customer name)
			if (search?.trim()) {
				const term = `%${search.trim().toLowerCase()}%`;
				conditions.push(
					or(
						ilike(customers.name, term),
						sql`${orders.id}::text ILIKE ${term}`,
					)!,
				);
			}

			const offset = (page - 1) * limit;

			const rows = await db
				.select({
					id: orders.id,
					customer_id: orders.customer_id,
					total_amount: orders.total_amount,
					status: orders.status,
					driver_id: orders.driver_id,
					finance_status: orders.finance_status,
					user_uid: orders.user_uid,
					created_at: orders.created_at,
					customer_id_val: customers.id,
					customer_name: customers.name,
					customer_phone: customers.phone,
					customer_address: customers.address,
				})
				.from(orders)
				.leftJoin(customers, eq(orders.customer_id, customers.id))
				.where(conditions.length > 0 ? and(...conditions) : undefined)
				.orderBy(desc(orders.created_at), desc(orders.id))
				.limit(limit)
				.offset(offset);

			// Safely resolve customer delivery routes without multiplying order rows
			const customerIds = Array.from(
				new Set(rows.map((r) => r.customer_id).filter(Boolean)),
			) as number[];
			const customerRouteMap = new Map<number, { id: number; name: string }>();

			if (customerIds.length > 0) {
				try {
					const stops = await db
						.select({
							customer_id: routeStops.customer_id,
							route_id: deliveryRoutes.id,
							route_name: deliveryRoutes.name,
						})
						.from(routeStops)
						.innerJoin(
							deliveryRoutes,
							eq(deliveryRoutes.id, routeStops.route_id),
						)
						.where(inArray(routeStops.customer_id, customerIds));

					for (const s of stops) {
						if (!customerRouteMap.has(s.customer_id)) {
							customerRouteMap.set(s.customer_id, {
								id: s.route_id,
								name: s.route_name,
							});
						}
					}
				} catch (e) {
					// Soft fallback if route tables aren't reachable
				}
			}

			// Ensure deduplicated unique orders
			const seenOrderIds = new Set<number>();
			const uniqueOrders = [];

			for (const r of rows) {
				if (seenOrderIds.has(r.id)) continue;
				seenOrderIds.add(r.id);

				const route = r.customer_id
					? (customerRouteMap.get(r.customer_id) ?? null)
					: null;

				uniqueOrders.push({
					id: r.id,
					customer_id: r.customer_id,
					total_amount: r.total_amount,
					status: r.status,
					driver_id: r.driver_id ?? null,
					finance_status: r.finance_status ?? undefined,
					user_uid: r.user_uid,
					created_at: r.created_at,
					customer: r.customer_name
						? {
								id: r.customer_id_val ?? undefined,
								name: r.customer_name,
								phone: r.customer_phone ?? null,
								address: r.customer_address ?? null,
							}
						: null,
					route,
				});
			}

			return uniqueOrders;
		}),

	create: roleProcedure(["admin", "manager", "auditor", "sales_person"])
		.meta({
			openapi: {
				method: "POST",
				path: "/orders",
				tags: ["Orders"],
				summary: "Create an order with items",
			},
		})
		.input(
			z.object({
				customerId: z.number(),
				paymentMethodId: z.number(),
				products: z.array(
					z.object({
						id: z.number(),
						quantity: z.number().positive(),
						price: z.number().nonnegative(),
					}),
				),
				total: z.number().nonnegative(),
				idempotencyKey: z.string().max(128).optional(),
			}),
		)
		.output(orderWithCustomerSchema)
		.mutation(async ({ ctx, input }) => {
			return db.transaction(async (tx: any) => {
				if (input.idempotencyKey) {
					const existingOrder = await tx.query.orders.findFirst({
						where: eq(orders.idempotency_key, input.idempotencyKey),
						with: { customer: true },
					});
					if (existingOrder) {
						return existingOrder;
					}
				}

				const [orderData] = await tx
					.insert(orders)
					.values({
						customer_id: input.customerId,
						branch_id: ctx.user?.branchId || 1,
						total_amount: input.total.toString(),
						user_uid: ctx.user.id,
						status: "completed",
						idempotency_key: input.idempotencyKey || null,
					})
					.returning();

				await tx.insert(orderItems).values(
					input.products.map((product) => ({
						order_id: orderData.id,
						product_id: product.id,
						quantity: product.quantity,
						price: product.price.toString(),
					})),
				);

				// Create Picking List task for Picker queue
				const [pl] = await tx
					.insert(pickLists)
					.values({
						order_id: orderData.id,
						reference_type: "sale",
						reference_id: orderData.id,
						status: "pending",
						priority: "normal",
						created_at: orderData.created_at || new Date(),
					})
					.returning();

				if (pl && input.products.length > 0) {
					await tx.insert(pickListItems).values(
						input.products.map((p) => ({
							pick_list_id: pl.id,
							product_id: p.id,
							quantity_ordered: p.quantity,
							quantity_picked: 0,
							status: "pending",
						})),
					);
				}

				// Centralized stock deduction for finalized order
				const branchId = ctx.user?.branchId || 1;
				await deductStockForOrder(tx, {
					orderId: orderData.id,
					branchId,
					items: input.products,
					referenceType: "sale",
				});

				// Audit Log
				await tx.insert(auditLogs).values({
					user_id: 1, // Assuming admin or current user
					action: "CREATE_ORDER",
					entity_type: "orders",
					entity_id: orderData.id,
					new_values: { orderData, items: input.products },
				});

				// Resolve safe payment method to prevent foreign key constraint violations
				let resolvedPaymentMethodId: number | null = null;
				if (input.paymentMethodId) {
					const [method] = await tx
						.select({ id: paymentMethods.id })
						.from(paymentMethods)
						.where(eq(paymentMethods.id, input.paymentMethodId))
						.limit(1);
					if (method) {
						resolvedPaymentMethodId = method.id;
					}
				}

				await tx.insert(transactions).values({
					order_id: orderData.id,
					payment_method_id: resolvedPaymentMethodId,
					amount: input.total.toString(),
					original_amount: input.total.toString(),
					adjustment_amount: "0",
					reconciliation_status: "pending",
					user_uid: ctx.user.id,
					status: "completed",
					category: "selling",
					type: "income",
					reference_type: "order",
					reference_id: orderData.id,
					description: `Payment for order #${orderData.id}`,
				});

				const customer = input.customerId
					? await tx.query.customers.findFirst({
							where: eq(customers.id, input.customerId),
							columns: { name: true },
						})
					: null;

				return { ...orderData, customer: customer ?? null };
			});

			// Fire-and-forget: notify pickers in the branch about the new order
			try {
				const branchId = ctx.user?.branchId || 1;
				const customerName = (result as any).customer?.name || "Customer";
				void notifyOrderCreated({
					orderId: (result as any).id,
					customerName,
					branchId,
				});
			} catch (notifErr) {
				console.warn("[orders.create] Picker notification error:", notifErr);
			}

			return result;
		}),

	update: roleProcedure(["admin", "manager", "auditor", "sales_person"])
		.meta({
			openapi: {
				method: "PATCH",
				path: "/orders/{id}",
				tags: ["Orders"],
				summary: "Update an order",
			},
		})
		.input(
			z.object({
				id: z.number(),
				status: z.enum(["completed", "pending", "cancelled"]).optional(),
			}),
		)
		.output(orderWithCustomerSchema)
		.mutation(async ({ ctx, input }) => {
			const { id, ...data } = input;
			const updateData: any = { ...data };

			const [updated] = await db
				.update(orders)
				.set(updateData)
				.where(eq(orders.id, id))
				.returning();

			if (!updated) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "Order not found",
				});
			}

			// Synchronize associated WMS picklist status with the new order status
			if (updated.status === "completed") {
				const existingPickList = await db.query.pickLists.findFirst({
					where: eq(pickLists.order_id, updated.id),
				});

				if (existingPickList) {
					await db
						.update(pickLists)
						.set({
							status:
								updated.status === "completed"
									? "pending"
									: updated.status === "cancelled"
										? "cancelled"
										: "pending",
						})
						.where(eq(pickLists.order_id, updated.id));
				} else {
					// Create Picklist for warehouse picker queue
					const [pl] = await db
						.insert(pickLists)
						.values({
							order_id: updated.id,
							reference_type: "sale",
							reference_id: updated.id,
							status: "pending",
							priority: "normal",
							created_at: updated.created_at || new Date(),
						})
						.returning();

					const items = await db
						.select()
						.from(orderItems)
						.where(eq(orderItems.order_id, updated.id));

					if (pl && items.length > 0) {
						await db.insert(pickListItems).values(
							items.map((it) => ({
								pick_list_id: pl.id,
								product_id: it.product_id,
								quantity_ordered: it.quantity,
								quantity_picked: 0,
								status: "pending",
							})),
						);
					}
				}
			} else if (updated.status === "cancelled") {
				await db
					.update(pickLists)
					.set({ status: "cancelled" })
					.where(eq(pickLists.order_id, updated.id));

				const targetBranchId = updated.branch_id || ctx.user?.branchId || 1;
				await restoreStockForOrder(db, {
					orderId: updated.id,
					branchId: targetBranchId,
					reason: "Status changed to cancelled",
				});

				await db
					.update(transactions)
					.set({ status: "cancelled" })
					.where(eq(transactions.order_id, updated.id));
			}

			const customer = updated?.customer_id
				? await db.query.customers.findFirst({
						where: eq(customers.id, updated.customer_id),
						columns: { name: true },
					})
				: null;

			return { ...updated, customer: customer ?? null };
		}),

	delete: roleProcedure([
		"admin",
		"manager",
		"sales_person",
		"sales",
		"salesperson",
	])
		.meta({
			openapi: {
				method: "DELETE",
				path: "/orders/{id}",
				tags: ["Orders"],
				summary: "Delete an order and its items",
			},
		})
		.input(z.object({ id: z.number(), reason: z.string().optional() }))
		.output(z.object({ success: z.boolean() }))
		.mutation(async ({ ctx, input }) => {
			await db.transaction(async (tx: any) => {
				const existingOrder = await tx.query.orders.findFirst({
					where: eq(orders.id, input.id),
				});

				// If order had deducted stock and is being deleted, restore stock cleanly
				if (existingOrder && existingOrder.status !== "cancelled") {
					const targetBranchId =
						existingOrder.branch_id || ctx.user?.branchId || 1;
					await restoreStockForOrder(tx, {
						orderId: input.id,
						branchId: targetBranchId,
						reason: input.reason || "Order Deleted",
					});
				}

				await tx
					.delete(transactions)
					.where(eq(transactions.order_id, input.id));
				await tx.delete(orderItems).where(eq(orderItems.order_id, input.id));
				await tx
					.delete(stockLedger)
					.where(
						and(
							eq(stockLedger.reference_id, input.id),
							eq(stockLedger.reference_type, "sale"),
						),
					);
				await tx
					.delete(pendingSync)
					.where(
						and(
							eq(pendingSync.entity_id, input.id),
							eq(pendingSync.entity_type, "order"),
						),
					);
				await tx
					.delete(auditLogs)
					.where(
						and(
							eq(auditLogs.entity_id, input.id),
							eq(auditLogs.entity_type, "orders"),
						),
					);
				await tx.delete(eWayBills).where(eq(eWayBills.order_id, input.id));
				const sRet = await tx
					.select({ id: salesReturns.id })
					.from(salesReturns)
					.where(eq(salesReturns.order_id, input.id));
				if (sRet.length > 0) {
					const ids = sRet.map((s: any) => s.id);
					await tx
						.delete(salesReturnItems)
						.where(inArray(salesReturnItems.return_id, ids));
				}
				await tx
					.delete(salesReturns)
					.where(eq(salesReturns.order_id, input.id));

				const pList = await tx
					.select({ id: pickLists.id })
					.from(pickLists)
					.where(eq(pickLists.order_id, input.id));
				if (pList.length > 0) {
					const ids = pList.map((p: any) => p.id);
					await tx
						.delete(pickListItems)
						.where(inArray(pickListItems.pick_list_id, ids));
					await tx
						.delete(packLists)
						.where(inArray(packLists.pick_list_id, ids));
				}
				await tx.delete(pickLists).where(eq(pickLists.order_id, input.id));

				await tx
					.delete(loyaltyHistory)
					.where(eq(loyaltyHistory.reference_id, String(input.id)));
				await tx.delete(orderAudits).where(eq(orderAudits.order_id, input.id));
				await tx
					.delete(proofOfDeliveries)
					.where(eq(proofOfDeliveries.order_id, input.id));
				await tx
					.delete(deliveryStops)
					.where(eq(deliveryStops.order_id, input.id));

				await tx
					.delete(orders)
					.where(
						and(eq(orders.id, input.id), eq(orders.user_uid, ctx.user.id)),
					);
			});
			return { success: true };
		}),

	// ════════════════════════════════════════════════════════════════════════
	// Salesperson-side: customer-order review & confirmation workflow.
	// Customer-submitted orders arrive as `pending_review` (see customer.ts) with
	// NO pricing. A salesperson opens one (→ under_review), edits items + applies
	// ERP pricing, then CONFIRMs — a transactional finalize that generates the
	// bill, deducts branch stock, writes the ledger + income transaction + audit,
	// and locks the order. Prices become customer-visible ONLY once confirmed.
	// ════════════════════════════════════════════════════════════════════════

	// PLACEHOLDER_SALES_PROCS

	// Inbox — customer orders awaiting a salesperson (pending_review/under_review).
	listPendingReview: roleProcedure([
		"admin",
		"manager",
		"sales_person",
		"salesperson",
		"sales",
		"biller",
		"cashier",
	])
		.input(z.void())
		.query(async ({ ctx }) => {
			const branchId = ctx.user?.branchId ?? null;

			const rows = await db.query.orders.findMany({
				columns: {
					id: true,
					status: true,
					notes: true,
					created_at: true,
				},
				where: and(
					inArray(orders.status, ["pending_review", "under_review"]),
					branchId
						? or(
								eq(orders.branch_id, branchId),
								sql`${orders.branch_id} IS NULL`,
							)
						: undefined,
				),
				orderBy: [desc(orders.created_at)],
				limit: 300,
				with: {
					customer: {
						columns: { id: true, name: true, phone: true, customer_code: true },
					},
					orderItems: { columns: { id: true } },
				},
			});
			return rows.map((o) => {
				let reviewedBy: string | null = null;
				if (o.notes) {
					const match = o.notes.match(/\[REVIEWED_BY:\s*([^\]]+)\]/);
					if (match && match[1]) {
						reviewedBy = match[1].trim();
					}
				}
				return {
					id: o.id,
					orderRef: `ORD-${o.id}`,
					status: o.status,
					customerName: o.customer?.name ?? "—",
					customerPhone: o.customer?.phone ?? null,
					customerCode: o.customer?.customer_code ?? null,
					itemsCount: o.orderItems.length,
					createdAt: o.created_at,
					reviewedBy,
				};
			});
		}),
	getPendingCount: roleProcedure([
		"admin",
		"manager",
		"sales_person",
		"salesperson",
		"sales",
		"biller",
		"cashier",
	])
		.input(z.void())
		.query(async ({ ctx }) => {
			const branchId = ctx.user?.branchId ?? null;
			const [row] = await db
				.select({ c: count() })
				.from(orders)
				.where(
					branchId
						? and(
								inArray(orders.status, ["pending_review", "under_review"]),
								or(
									eq(orders.branch_id, branchId),
									sql`${orders.branch_id} IS NULL`,
								),
							)
						: inArray(orders.status, ["pending_review", "under_review"]),
				);
			return Number(row?.c ?? 0);
		}),

	// PLACEHOLDER_SALES_PROCS_2

	// Full detail for the review screen — includes customer contact + ERP price
	// suggestions so the salesperson can quote. Staff-only, so pricing is fine here.
	getForReview: roleProcedure(["admin", "manager", "sales_person"])
		.input(z.object({ id: z.number() }))
		.query(async ({ ctx, input }) => {
			const order = await db.query.orders.findFirst({
				where: eq(orders.id, input.id),
				with: {
					customer: true,
					orderItems: {
						with: {
							product: {
								columns: {
									id: true,
									name: true,
									category: true,
									unit: true,
									sku: true,
									buying_price: true,
									price: true,
								},
							},
						},
					},
				},
			});
			if (!order)
				throw new TRPCError({ code: "NOT_FOUND", message: "Order not found" });

			let reviewedBy: string | null = null;
			const notesText = order.notes || "";
			const match = notesText.match(/\[REVIEWED_BY:\s*([^\]]+)\]/);
			if (match && match[1]) {
				reviewedBy = match[1].trim();
			} else {
				const currentSalesPersonName =
					ctx.user?.name || ctx.user?.email?.split("@")[0] || "Salesperson";
				reviewedBy = currentSalesPersonName;
				const updatedNotes = notesText
					? `${notesText} [REVIEWED_BY: ${currentSalesPersonName}]`
					: `[REVIEWED_BY: ${currentSalesPersonName}]`;
				try {
					await db
						.update(orders)
						.set({ notes: updatedNotes, status: "under_review" })
						.where(eq(orders.id, input.id));
				} catch (e) {
					console.warn("[getForReview] Failed to set reviewedBy:", e);
				}
			}

			const productIds = (order.orderItems ?? [])
				.map((it) => it.product_id)
				.filter(Boolean) as number[];

			const stockMap = new Map<number, number>();
			if (productIds.length > 0) {
				const stocks = await db
					.select({
						productId: branchInventory.product_id,
						stock: sql<number>`coalesce(sum(${branchInventory.in_stock}), 0)::numeric`,
					})
					.from(branchInventory)
					.where(
						and(
							inArray(branchInventory.product_id, productIds),
							order.branch_id
								? eq(branchInventory.branch_id, order.branch_id)
								: sql`true`,
						),
					)
					.groupBy(branchInventory.product_id);

				for (const s of stocks) {
					stockMap.set(s.productId, Number(s.stock));
				}
			}

			return {
				id: order.id,
				orderRef: `ORD-${order.id}`,
				status: order.status,
				createdAt: order.created_at,
				branchId: order.branch_id,
				totalAmount: Number(order.total_amount ?? 0),
				discountAmount: Number(order.discount_amount ?? 0),
				deliveryAddress: order.shipping_address,
				customerNotes: order.notes,
				reviewedBy,
				customer: {
					id: order.customer?.id ?? 0,
					name: order.customer?.name ?? "Guest",
					phone: order.customer?.phone ?? null,
					email: order.customer?.email ?? null,
					address: order.customer?.address ?? null,
					customerCode: order.customer?.customer_code ?? null,
				},
				items: (order.orderItems ?? []).map((it) => ({
					id: it.id,
					productId: it.product_id,
					name: it.product?.name ?? "Unknown",
					productName: it.product?.name ?? "Unknown",
					sku: it.product?.sku ?? "—",
					unit: it.product?.unit ?? "pcs",
					quantity: Number(it.quantity),
					price: Number(it.price || it.product?.price || 0),
					basePrice: Number(it.product?.buying_price ?? 0),
					catalogPrice: Number(it.product?.price ?? 0),
					stock: Number(stockMap.get(it.product_id as number) ?? 0),
				})),
			};
		}),

	// PLACEHOLDER_SALES_PROCS_3

	// Edit the order under review: add/remove items, change quantities, and apply
	// ERP pricing. Recomputes the running total and moves the order to
	// `under_review`. Rejected once the order is confirmed/locked. Does NOT touch
	// stock — inventory is only committed at confirmOrder.
	updateReviewItems: roleProcedure(["admin", "manager", "sales_person"])
		.input(
			z.object({
				id: z.number(),
				items: z
					.array(
						z.object({
							productId: z.number().int().positive(),
							quantity: z.number().positive(),
							price: z.number().nonnegative(),
						}),
					)
					.min(1),
				discountAmount: z.number().nonnegative().optional(),
			}),
		)
		.mutation(async ({ input }) => {
			return await db.transaction(async (tx) => {
				const existing = await tx.query.orders.findFirst({
					where: eq(orders.id, input.id),
				});
				if (!existing)
					throw new TRPCError({
						code: "NOT_FOUND",
						message: "Order not found",
					});
				if (
					existing.locked ||
					existing.status === "confirmed" ||
					existing.status === "completed"
				) {
					throw new TRPCError({
						code: "CONFLICT",
						message: "Order is already confirmed and can no longer be edited.",
					});
				}

				// Validate referenced products exist and are orderable.
				const productIds = [...new Set(input.items.map((i) => i.productId))];
				const valid = await tx
					.select({ id: products.id })
					.from(products)
					.where(
						and(
							inArray(products.id, productIds),
							eq(products.is_deleted, false),
						),
					);
				const validIds = new Set(valid.map((p) => p.id));
				for (const it of input.items) {
					if (!validIds.has(it.productId)) {
						throw new TRPCError({
							code: "BAD_REQUEST",
							message: `Product ${it.productId} is not available.`,
						});
					}
				}

				// Preserve customer's initial submitted items as original_items for dashboard diffing
				if (!existing.original_items) {
					const prevItems = await tx
						.select()
						.from(orderItems)
						.where(eq(orderItems.order_id, input.id));
					if (prevItems.length > 0) {
						const prodIds = prevItems
							.map((p) => p.product_id)
							.filter(Boolean) as number[];
						const prods =
							prodIds.length > 0
								? await tx
										.select({
											id: products.id,
											name: products.name,
											sku: products.sku,
										})
										.from(products)
										.where(inArray(products.id, prodIds))
								: [];
						const prodMap = new Map(prods.map((p) => [p.id, p]));
						const origList = prevItems.map((pi) => ({
							productId: pi.product_id,
							quantity: Number(pi.quantity),
							price: Number(pi.price),
							name: prodMap.get(pi.product_id as number)?.name ?? "Product",
							sku: prodMap.get(pi.product_id as number)?.sku ?? "",
						}));
						await tx
							.update(orders)
							.set({ original_items: origList })
							.where(eq(orders.id, input.id));
					}
				}

				// Replace the item set with the salesperson-priced version.
				await tx.delete(orderItems).where(eq(orderItems.order_id, input.id));
				await tx.insert(orderItems).values(
					input.items.map((it) => ({
						order_id: input.id,
						product_id: it.productId,
						quantity: it.quantity,
						price: it.price.toString(),
					})),
				);

				const subtotal = input.items.reduce(
					(acc, it) => acc + it.price * it.quantity,
					0,
				);
				const discount = input.discountAmount ?? 0;
				const total = Math.max(0, subtotal - discount);

				await tx
					.update(orders)
					.set({
						total_amount: total.toString(),
						discount_amount: discount.toString(),
						status: "under_review",
					})
					.where(eq(orders.id, input.id));

				return { success: true, orderId: input.id, subtotal, discount, total };
			});
		}),

	// Update items on a confirmed order with accurate inventory delta adjustments
	updateConfirmedOrderItems: roleProcedure(["admin", "manager", "sales_person"])
		.input(
			z.object({
				id: z.number(),
				items: z
					.array(
						z.object({
							productId: z.number().int().positive(),
							quantity: z.number().positive(),
							price: z.number().nonnegative(),
						}),
					)
					.min(1),
				reason: z.string().optional(),
			}),
		)
		.mutation(async ({ input }) => {
			return await db.transaction(async (tx) => {
				const existing = await tx.query.orders.findFirst({
					where: eq(orders.id, input.id),
				});
				if (!existing) {
					throw new TRPCError({
						code: "NOT_FOUND",
						message: "Order not found",
					});
				}
				if (existing.status === "cancelled") {
					throw new TRPCError({
						code: "BAD_REQUEST",
						message: "Cannot edit items on a cancelled order.",
					});
				}

				const branchId = existing.branch_id || 1;

				// Adjust stock for item quantity changes (deltas)
				await adjustStockForOrderQuantityChange(tx, {
					orderId: existing.id,
					branchId,
					newItems: input.items,
				});

				// Update orderItems
				await tx.delete(orderItems).where(eq(orderItems.order_id, input.id));
				await tx.insert(orderItems).values(
					input.items.map((it) => ({
						order_id: input.id,
						product_id: it.productId,
						quantity: it.quantity.toString(),
						price: it.price.toString(),
					})),
				);

				// Recalculate total
				const subtotal = input.items.reduce(
					(sum, it) => sum + it.quantity * it.price,
					0,
				);
				const discount = Number(existing.discount_amount ?? 0);
				const extra = Number(existing.other_charges ?? 0);
				const total = Math.max(0, subtotal - discount + extra);

				const [updated] = await tx
					.update(orders)
					.set({
						total_amount: total.toFixed(2),
					})
					.where(eq(orders.id, input.id))
					.returning();

				return { success: true, order: updated };
			});
		}),

	// PLACEHOLDER_SALES_PROCS_4

	// CONFIRM — the protected, transactional finalize. Sets final pricing, deducts
	// branch stock (with availability guard), writes the stock ledger + income
	// transaction + audit, then flips the order to `confirmed` + locked via a
	// concurrency-guarded UPDATE so two racing confirms can NEVER double-invoice.
	// Any throw rolls the whole thing back — the order stays reviewable, never a
	// false "completed". The invoice is the confirmed order (INV-{id} convention).
	confirmOrder: roleProcedure(["admin", "manager", "sales_person"])
		.input(
			z.object({
				id: z.number(),
				paymentMethodId: z.number().optional(),
				routeId: z.number().optional(),
				// Optional final priced item set; if omitted, the stored items
				// (already priced via updateReviewItems) are used as-is.
				items: z
					.array(
						z.object({
							productId: z.number().int().positive(),
							quantity: z.number().positive(),
							price: z.number().nonnegative(),
						}),
					)
					.optional(),
				discountAmount: z.number().nonnegative().optional(),
				cgstAmount: z.number().nonnegative().optional(),
				sgstAmount: z.number().nonnegative().optional(),
				igstAmount: z.number().nonnegative().optional(),
			}),
		)
		.mutation(async ({ ctx, input }) => {
			const result = await db.transaction(async (tx) => {
				const existing = await tx.query.orders.findFirst({
					where: eq(orders.id, input.id),
				});
				if (!existing)
					throw new TRPCError({
						code: "NOT_FOUND",
						message: "Order not found",
					});
				const REVIEWABLE_STATUSES = [
					"pending_review",
					"under_review",
					"pending",
					"draft",
					"created",
					"placed",
					"review",
					"submitted",
					"",
				];
				const currentStatus = (existing.status ?? "").toLowerCase();

				if (
					existing.locked ||
					currentStatus === "confirmed" ||
					currentStatus === "completed"
				) {
					throw new TRPCError({
						code: "CONFLICT",
						message: "Order is already confirmed and cannot be re-confirmed.",
					});
				}

				if (!REVIEWABLE_STATUSES.includes(currentStatus)) {
					throw new TRPCError({
						code: "CONFLICT",
						message: `Order #${existing.id} is in "${existing.status}" status and cannot be confirmed.`,
					});
				}

				const branchId = existing.branch_id || ctx.user?.branchId || 1;

				// Resolve the final priced item set.
				let finalItems: {
					productId: number;
					quantity: number;
					price: number;
				}[];
				if (input.items && input.items.length > 0) {
					finalItems = input.items;

					// Preserve customer's initial submitted items as original_items for dashboard diffing
					if (!existing.original_items) {
						const prevItems = await tx
							.select()
							.from(orderItems)
							.where(eq(orderItems.order_id, input.id));
						if (prevItems.length > 0) {
							const prodIds = prevItems
								.map((p) => p.product_id)
								.filter(Boolean) as number[];
							const prods =
								prodIds.length > 0
									? await tx
											.select({
												id: products.id,
												name: products.name,
												sku: products.sku,
											})
											.from(products)
											.where(inArray(products.id, prodIds))
									: [];
							const prodMap = new Map(prods.map((p) => [p.id, p]));
							const origList = prevItems.map((pi) => ({
								productId: pi.product_id,
								quantity: Number(pi.quantity),
								price: Number(pi.price),
								name: prodMap.get(pi.product_id as number)?.name ?? "Product",
								sku: prodMap.get(pi.product_id as number)?.sku ?? "",
							}));
							await tx
								.update(orders)
								.set({ original_items: origList })
								.where(eq(orders.id, input.id));
						}
					}

					await tx.delete(orderItems).where(eq(orderItems.order_id, input.id));
					await tx.insert(orderItems).values(
						finalItems.map((it) => ({
							order_id: input.id,
							product_id: it.productId,
							quantity: it.quantity.toString(),
							price: it.price.toString(),
						})),
					);
				} else {
					const stored = await tx
						.select()
						.from(orderItems)
						.where(eq(orderItems.order_id, input.id));
					finalItems = stored.map((it) => ({
						productId: it.product_id as number,
						quantity: Number(it.quantity),
						price: Number(it.price),
					}));
				}

				if (finalItems.length === 0) {
					throw new TRPCError({
						code: "BAD_REQUEST",
						message: "Cannot confirm an order with no items.",
					});
				}
				// Every line must carry a real (non-zero) price at confirmation.
				if (finalItems.some((it) => !(it.price > 0))) {
					throw new TRPCError({
						code: "BAD_REQUEST",
						message: "All items must be priced before confirming.",
					});
				}

				// ── Centralized stock deduction (branch inventory & stock ledger) ─────────────
				await deductStockForOrder(tx, {
					orderId: input.id,
					branchId,
					items: finalItems,
					referenceType: "sale",
				});

				// ── Totals ────────────────────────────────────────────────────
				const subtotal = finalItems.reduce(
					(acc, it) => acc + it.price * it.quantity,
					0,
				);
				const discount =
					input.discountAmount ?? Number(existing.discount_amount ?? 0);
				const cgst = input.cgstAmount ?? 0;
				const sgst = input.sgstAmount ?? 0;
				const igst = input.igstAmount ?? 0;
				const productsTotal = Math.max(0, subtotal - discount + cgst + sgst + igst);

				// ── Previous Balance & Ledger Reconciliation (FIFO Auto-Adjustment) ──
				let previousBalanceAdjustment = 0;
				const adjustmentDetails: Array<{
					ledgerId: number;
					originalInvoiceId: number | null;
					type: "outstanding" | "advance";
					amountApplied: number;
					originalAmount: number;
					remainingAmountBefore: number;
					remainingAmountAfter: number;
					reason: string | null;
				}> = [];

				let finalTotal = productsTotal;

				if (existing.customer_id) {
					const openEntries = await tx
						.select()
						.from(customerLedger)
						.where(
							and(
								eq(customerLedger.customer_id, existing.customer_id),
								eq(customerLedger.status, "open"),
							),
						)
						.orderBy(customerLedger.created_at);

					for (const entry of openEntries) {
						const remaining = Number(entry.remaining_amount ?? entry.amount ?? 0);
						if (remaining <= 0) continue;

						if (entry.balance_type === "outstanding" || entry.type === "debit") {
							// Customer owes money from previous invoice -> Carry forward & add to bill
							previousBalanceAdjustment += remaining;
							finalTotal += remaining;

							adjustmentDetails.push({
								ledgerId: entry.id,
								originalInvoiceId: entry.original_invoice_id ?? entry.reference_id ?? null,
								type: "outstanding",
								amountApplied: remaining,
								originalAmount: Number(entry.amount ?? remaining),
								remainingAmountBefore: remaining,
								remainingAmountAfter: 0,
								reason: entry.reason ?? "Previous unpaid balance carry-forward",
							});

							await tx
								.update(customerLedger)
								.set({
									remaining_amount: "0",
									status: "closed",
									applied_invoice_id: input.id,
								})
								.where(eq(customerLedger.id, entry.id));
						} else if (entry.balance_type === "advance" || entry.type === "credit") {
							// Customer has advance / credit -> Deduct up to finalTotal
							if (finalTotal <= 0) continue;

							const deductAmount = Math.min(finalTotal, remaining);
							const remainingAfter = remaining - deductAmount;

							previousBalanceAdjustment -= deductAmount;
							finalTotal -= deductAmount;

							adjustmentDetails.push({
								ledgerId: entry.id,
								originalInvoiceId: entry.original_invoice_id ?? entry.reference_id ?? null,
								type: "advance",
								amountApplied: deductAmount,
								originalAmount: Number(entry.amount ?? remaining),
								remainingAmountBefore: remaining,
								remainingAmountAfter: remainingAfter,
								reason: entry.reason ?? "Previous advance payment credit",
							});

							await tx
								.update(customerLedger)
								.set({
									remaining_amount: remainingAfter.toFixed(2),
									status: remainingAfter <= 0 ? "closed" : "open",
									applied_invoice_id: input.id,
								})
								.where(eq(customerLedger.id, entry.id));
						}
					}

					// Keep customer cached balances (store_credit, credit_used) in sync
					if (adjustmentDetails.length > 0) {
						const [cust] = await tx
							.select({
								id: customers.id,
								store_credit: customers.store_credit,
								credit_used: customers.credit_used,
							})
							.from(customers)
							.where(eq(customers.id, existing.customer_id))
							.limit(1);

						if (cust) {
							let currentStoreCredit = Number(cust.store_credit ?? 0);
							let currentCreditUsed = Number(cust.credit_used ?? 0);

							for (const adj of adjustmentDetails) {
								if (adj.type === "outstanding") {
									currentCreditUsed = Math.max(0, currentCreditUsed - adj.amountApplied);
								} else if (adj.type === "advance") {
									currentStoreCredit = Math.max(0, currentStoreCredit - adj.amountApplied);
								}
							}

							await tx
								.update(customers)
								.set({
									store_credit: currentStoreCredit.toFixed(2),
									credit_used: currentCreditUsed.toFixed(2),
								})
								.where(eq(customers.id, cust.id));
						}
					}
				}

				// ── Safe Payment Method Resolution ────────────────────────────
				let safePaymentMethodId: number | null = null;
				const requestedMethodId =
					input.paymentMethodId ?? existing.payment_method_id;
				if (requestedMethodId) {
					const [validMethod] = await tx
						.select({ id: paymentMethods.id })
						.from(paymentMethods)
						.where(eq(paymentMethods.id, requestedMethodId))
						.limit(1);
					if (validMethod) {
						safePaymentMethodId = validMethod.id;
					}
				}
				if (!safePaymentMethodId) {
					const [firstMethod] = await tx
						.select({ id: paymentMethods.id })
						.from(paymentMethods)
						.limit(1);
					if (firstMethod) {
						safePaymentMethodId = firstMethod.id;
					}
				}

				// ── Income transaction (bill) ───────────────────────────────────
				await tx.insert(transactions).values({
					order_id: input.id,
					payment_method_id: safePaymentMethodId,
					amount: finalTotal.toString(),
					original_amount: productsTotal.toString(),
					adjustment_amount: previousBalanceAdjustment.toString(),
					reconciliation_status: "pending",
					user_uid: ctx.user.id,
					branch_id: branchId,
					type: "in",
					category: "sale",
					status: "completed",
					reference_type: "order",
					reference_id: input.id,
					description: `Payment for order #${input.id}`,
				});

				// ── Audit ────────────────────────────────────────────────────────
				let changedBy: number | null = null;
				if (ctx.user?.email) {
					const staffRec = await tx.query.staff.findFirst({
						where: eq(staff.email, ctx.user.email),
					});
					changedBy = staffRec?.id ?? null;
				}
				await tx.insert(orderAudits).values({
					order_id: input.id,
					action: "confirm",
					reason: "Customer order confirmed by salesperson",
					previous_state: existing,
					changed_by: changedBy,
				});

				// ── Concurrency-guarded finalize ────────────────────────────────
				// Only one confirm can win: the UPDATE matches ONLY while the order is
				// still reviewable + unlocked. A racing confirm sees 0 rows and aborts,
				// rolling back its stock/ledger/transaction writes — never a double bill.
				const confirmed = await tx
					.update(orders)
					.set({
						status: "confirmed",
						locked: true,
						total_amount: finalTotal.toString(),
						previous_balance_adjustment: previousBalanceAdjustment.toFixed(2),
						adjustment_details: adjustmentDetails.length > 0 ? adjustmentDetails : null,
						discount_amount: discount.toString(),
						cgst_amount: cgst.toString(),
						sgst_amount: sgst.toString(),
						igst_amount: igst.toString(),
						payment_method_id: safePaymentMethodId,
					})
					.where(and(eq(orders.id, input.id), eq(orders.locked, false)))
					.returning();

				if (confirmed.length === 0) {
					throw new TRPCError({
						code: "CONFLICT",
						message: "Order was already confirmed by another session.",
					});
				}

				// Optional Route assignment to customer during order confirmation
				if (input.routeId && existing.customer_id) {
					const [existingStop] = await tx
						.select()
						.from(routeStops)
						.where(
							and(
								eq(routeStops.route_id, input.routeId),
								eq(routeStops.customer_id, existing.customer_id),
							),
						);
					if (!existingStop) {
						const stopsOnRoute = await tx
							.select()
							.from(routeStops)
							.where(eq(routeStops.route_id, input.routeId));
						await tx.insert(routeStops).values({
							route_id: input.routeId,
							customer_id: existing.customer_id,
							sequence: stopsOnRoute.length + 1,
						});
					}
				}

				// Mark the customer submit-sync row processed (best-effort).
				await tx
					.update(pendingSync)
					.set({ status: "completed" })
					.where(
						and(
							eq(pendingSync.entity_id, input.id),
							eq(pendingSync.entity_type, "order"),
						),
					);

				return {
					success: true,
					orderId: input.id,
					branchId,
					invoiceNo: `INV-${input.id}`,
					total,
					items: finalItems,
				};
			});

			try {
				// ── Create Picking List (Picklist) task for Picker queue OUTSIDE transaction ──────────
				const existingPick = await db.query.pickLists.findFirst({
					where: eq(pickLists.order_id, result.orderId),
				});

				let pl = existingPick;
				if (!pl) {
					const [newPl] = await db
						.insert(pickLists)
						.values({
							order_id: result.orderId,
							reference_type: "sale",
							reference_id: result.orderId,
							status: "pending",
							priority: "normal",
						})
						.returning();
					pl = newPl;
				} else {
					await db
						.update(pickLists)
						.set({ status: "pending" })
						.where(eq(pickLists.id, pl.id));
				}

				if (pl && result.items) {
					const existingItems = await db
						.select()
						.from(pickListItems)
						.where(eq(pickListItems.pick_list_id, pl.id));

					if (existingItems.length > 0) {
						await db
							.delete(pickListItems)
							.where(eq(pickListItems.pick_list_id, pl.id));
					}
					await db.insert(pickListItems).values(
						result.items.map((it) => ({
							pick_list_id: pl!.id,
							product_id: it.productId,
							quantity_ordered: it.quantity,
							quantity_picked: 0,
							status: "pending",
						})),
					);
				}

				// ── Send targeted, WMS-scoped in-app notifications to pickers & packers (Batched) ──
				if (pl) {
					const activeStaff = await db.select().from(staff);
					const notificationBatch: any[] = [];
					for (const s of activeStaff) {
						const normalizedRole = s.role ? s.role.toLowerCase() : "";
						if (normalizedRole === "picker") {
							notificationBatch.push({
								user_id: s.id,
								branch_id: result.branchId,
								type: "picking",
								channel: "in_app",
								priority: "high",
								title: "New Picking Task Available!",
								message: `Picklist PL-${pl.id} (Order ORD-${result.orderId}) is ready for picking. Please assign yourself and start picking immediately.`,
								reference_type: "pick_lists",
								reference_id: pl.id,
								status: "pending",
							});
						} else if (
							normalizedRole === "packer" ||
							normalizedRole === "warehouse_supervisor"
						) {
							notificationBatch.push({
								user_id: s.id,
								branch_id: result.branchId,
								type: "packing",
								channel: "in_app",
								priority: "normal",
								title: "🏷️ New Packing Task Queued",
								message: `Order ORD-${result.orderId} is confirmed and has been queued for picking and subsequent packing.`,
								reference_type: "packages",
								reference_id: pl.id,
								status: "pending",
							});
						}
					}
					if (notificationBatch.length > 0) {
						await db.insert(notifications).values(notificationBatch);
					}
				}
			} catch (err) {
				console.warn(
					"[confirmOrder] Failed to auto-generate WMS pick list:",
					err,
				);
			}

			return {
				success: result.success,
				orderId: result.orderId,
				invoiceNo: result.invoiceNo,
				total: result.total,
			};
		}),

	// ── Explicit Route Assignment for Sales / Manager ─────────────────────────
	assignRoute: roleProcedure([
		"admin",
		"manager",
		"sales_person",
		"delivery_manager",
	])
		.input(
			z.object({
				orderId: z.number(),
				routeId: z.number(),
			}),
		)
		.mutation(async ({ ctx, input }) => {
			const order = await db.query.orders.findFirst({
				where: eq(orders.id, input.orderId),
			});
			if (!order || !order.customer_id) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "Order or linked customer record not found",
				});
			}

			// Check if stop already exists for this route and customer
			const [existingStop] = await db
				.select()
				.from(routeStops)
				.where(
					and(
						eq(routeStops.route_id, input.routeId),
						eq(routeStops.customer_id, order.customer_id),
					),
				);

			if (!existingStop) {
				const stopsOnRoute = await db
					.select()
					.from(routeStops)
					.where(eq(routeStops.route_id, input.routeId));
				await db.insert(routeStops).values({
					route_id: input.routeId,
					customer_id: order.customer_id,
					sequence: stopsOnRoute.length + 1,
				});
			}

			const [route] = await db
				.select()
				.from(deliveryRoutes)
				.where(eq(deliveryRoutes.id, input.routeId));

			return {
				success: true,
				orderId: input.orderId,
				routeId: input.routeId,
				routeName: route?.name || `Route #${input.routeId}`,
			};
		}),

	// ── Cancel Order with Reason (Salesperson / Manager / Admin) ──────────────
	cancelOrder: roleProcedure(["admin", "manager", "sales_person", "sales"])
		.input(
			z.object({
				id: z.number(),
				reason: z.string().min(2, "Cancellation reason is required"),
				notes: z.string().optional(),
			}),
		)
		.mutation(async ({ ctx, input }) => {
			const existing = await db.query.orders.findFirst({
				where: eq(orders.id, input.id),
			});
			if (!existing) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "Order not found",
				});
			}

			if (existing.status === "cancelled") {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "This order is already cancelled.",
				});
			}

			let changedBy: number | null = null;
			if (ctx.user?.email) {
				const staffRec = await db.query.staff.findFirst({
					where: eq(staff.email, ctx.user.email),
				});
				changedBy = staffRec?.id ?? null;
			}

			await db.transaction(async (tx) => {
				// Record in orderAudits
				await tx.insert(orderAudits).values({
					order_id: input.id,
					action: "cancel",
					reason: `[Cancelled by Customer/Sales] ${input.reason}${input.notes ? ` - ${input.notes}` : ""}`,
					previous_state: existing,
					changed_by: changedBy,
				});

				// Update order status to cancelled
				await tx
					.update(orders)
					.set({
						status: "cancelled",
						locked: true,
					})
					.where(eq(orders.id, input.id));

				// Centralized stock restoration (branch inventory & stock ledger)
				const targetBranchId = existing.branch_id || ctx.user?.branchId || 1;
				await restoreStockForOrder(tx, {
					orderId: input.id,
					branchId: targetBranchId,
					reason: input.reason,
					actorId: changedBy,
				});

				// If there is any associated pick list, mark it as cancelled
				await tx
					.update(pickLists)
					.set({
						status: "cancelled",
					})
					.where(eq(pickLists.order_id, input.id));

				// Void/cancel transactions for this order
				await tx
					.update(transactions)
					.set({ status: "cancelled" })
					.where(eq(transactions.order_id, input.id));
			});

			return { success: true, orderId: input.id };
		}),

	// ── List Cancelled Orders with full details and audit reasons ──────────────
	listCancelledOrders: roleProcedure([
		"admin",
		"manager",
		"sales_person",
		"sales",
	])
		.input(
			z
				.object({
					search: z.string().optional(),
					limit: z.number().optional().default(100),
				})
				.optional(),
		)
		.query(async ({ ctx, input }) => {
			const branchId = ctx.user?.branchId ?? null;
			const search = input?.search?.trim()?.toLowerCase();

			const rows = await db.query.orders.findMany({
				where: and(
					or(
						eq(orders.status, "cancelled"),
						eq(orders.status, "canceled"),
						sql`LOWER(${orders.status}) = 'cancelled'`,
						sql`LOWER(${orders.status}) = 'canceled'`,
					),
					branchId
						? or(
								eq(orders.branch_id, branchId),
								sql`${orders.branch_id} IS NULL`,
							)
						: undefined,
				),
				orderBy: [desc(orders.created_at)],
				limit: input?.limit ?? 100,
				with: {
					customer: true,
					orderItems: {
						with: {
							product: true,
						},
					},
					orderAudits: {
						orderBy: [desc(orderAudits.created_at)],
						with: {
							changedBy: true,
						},
					},
				},
			});

			return rows
				.filter((o) => {
					if (!search) return true;
					const ref = `ORD-${o.id}`.toLowerCase();
					const cust = (o.customer?.name ?? "").toLowerCase();
					const phone = (o.customer?.phone ?? "").toLowerCase();
					return (
						ref.includes(search) ||
						cust.includes(search) ||
						phone.includes(search)
					);
				})
				.map((o) => {
					const cancelAudit =
						o.orderAudits?.find(
							(a: any) =>
								a.action === "cancel" ||
								a.action === "cancelled" ||
								(a.reason && a.reason.toLowerCase().includes("cancel")),
						) || o.orderAudits?.[0];

					return {
						id: o.id,
						orderRef: `ORD-${o.id}`,
						status: "cancelled",
						createdAt: o.created_at,
						totalAmount: Number(o.total_amount || 0),
						discountAmount: Number(o.discount_amount || 0),
						customer: o.customer
							? {
									id: o.customer.id,
									name: o.customer.name,
									phone: o.customer.phone,
									address: o.customer.address,
									customerCode: o.customer.customer_code,
								}
							: null,
						items: (o.orderItems || []).map((it: any) => ({
							id: it.id,
							productId: it.product_id,
							name: it.product?.name || `Item #${it.product_id}`,
							sku: it.product?.sku || "—",
							quantity: it.quantity,
							price: Number(it.price || it.product?.price || 0),
							unit: it.product?.unit || "Pcs",
						})),
						cancelReason:
							cancelAudit?.reason || "Customer requested cancellation",
						cancelledBy: cancelAudit?.changedBy?.name || "Sales Team",
						cancelledAt: cancelAudit?.created_at || o.created_at,
					};
				});
		}),

	// ── Comprehensive Sales Analytics & Report Data Aggregator ────────────────
	getComprehensiveSalesReport: roleProcedure([
		"admin",
		"manager",
		"auditor",
		"sales_person",
		"salesperson",
		"sales",
		"biller",
	])
		.input(
			z.object({
				startDate: z.string().optional(),
				endDate: z.string().optional(),
				search: z.string().optional(),
			}),
		)
		.query(async ({ ctx, input }) => {
			const branchId = ctx.user?.branchId ?? null;
			const privilegedRoles = [
				"admin",
				"super_admin",
				"manager",
				"finance",
				"warehouse_manager",
				"accountant",
			];
			const isPrivileged =
				ctx.user?.isSuperadmin ||
				Boolean(ctx.user?.role && privilegedRoles.includes(ctx.user.role));

			const baseScope = branchId
				? isPrivileged
					? eq(orders.branch_id, branchId)
					: and(
							eq(orders.branch_id, branchId),
							eq(orders.user_uid, ctx.user?.id),
						)
				: isPrivileged
					? undefined
					: eq(orders.user_uid, ctx.user?.id);

			const conditions = [
				ne(orders.status, "cancelled"),
				ne(orders.status, "canceled"),
			];
			if (baseScope) conditions.push(baseScope);

			if (input.startDate) {
				const fromDate = new Date(input.startDate);
				fromDate.setHours(0, 0, 0, 0);
				conditions.push(gte(orders.created_at, fromDate));
			}
			if (input.endDate) {
				const toDate = new Date(input.endDate);
				toDate.setHours(23, 59, 59, 999);
				conditions.push(lte(orders.created_at, toDate));
			}

			if (input.search?.trim()) {
				const term = `%${input.search.trim().toLowerCase()}%`;
				conditions.push(
					or(
						ilike(customers.name, term),
						sql`${orders.id}::text ILIKE ${term}`,
					)!,
				);
			}

			// Fetch all matching non-cancelled orders with full relations
			const matchingOrders = await db.query.orders.findMany({
				where: and(...conditions),
				orderBy: [desc(orders.created_at)],
				with: {
					customer: true,
					orderItems: {
						with: {
							product: true,
						},
					},
				},
			});

			// Fetch all staff users for salesperson mapping
			const staffList = await db.select().from(staff);
			const staffMap = new Map<
				string,
				{ id: number; name: string; email: string }
			>();
			for (const s of staffList) {
				if (s.email)
					staffMap.set(s.email.toLowerCase(), {
						id: s.id,
						name: s.name,
						email: s.email,
					});
			}

			// Fetch customer route mapping
			const customerIds = Array.from(
				new Set(matchingOrders.map((o) => o.customer_id).filter(Boolean)),
			) as number[];

			const customerRouteMap = new Map<
				number,
				{ routeId: number; routeName: string; villageName: string }
			>();

			if (customerIds.length > 0) {
				try {
					const stops = await db
						.select({
							customer_id: routeStops.customer_id,
							route_id: deliveryRoutes.id,
							route_name: deliveryRoutes.name,
						})
						.from(routeStops)
						.innerJoin(
							deliveryRoutes,
							eq(deliveryRoutes.id, routeStops.route_id),
						)
						.where(inArray(routeStops.customer_id, customerIds));

					for (const s of stops) {
						if (!customerRouteMap.has(s.customer_id)) {
							customerRouteMap.set(s.customer_id, {
								routeId: s.route_id,
								routeName: s.route_name,
								villageName: "General Area",
							});
						}
					}
				} catch (e) {}
			}

			// Aggregations
			let totalSalesAmount = 0;
			let totalItemsSoldQuantity = 0;
			const uniqueCustomerSet = new Set<number>();
			const uniqueRouteSet = new Set<string>();
			const uniqueVillageSet = new Set<string>();

			// Detailed Order Lines Array for Operational CSV
			const detailedOrderLines: any[] = [];

			// Customer Performance Aggregation
			const customerAggMap = new Map<
				number,
				{
					id: number;
					name: string;
					code: string;
					phone: string;
					address: string;
					village: string;
					route: string;
					salesPerson: string;
					orderCount: number;
					totalQty: number;
					totalAmount: number;
					firstOrderDate: Date | null;
					lastOrderDate: Date | null;
				}
			>();

			// Product Performance Aggregation
			const productAggMap = new Map<
				number,
				{
					id: number;
					name: string;
					category: string;
					unit: string;
					price: number;
					orderCount: number;
					uniqueCustomerSet: Set<number>;
					totalQty: number;
					totalSalesAmount: number;
				}
			>();

			// Route Demand Aggregation
			const routeAggMap = new Map<
				string,
				{
					routeName: string;
					orderCount: number;
					customerSet: Set<number>;
					totalQty: number;
					totalSalesAmount: number;
					productQtyMap: Map<string, number>;
				}
			>();

			// Village / Area Demand Aggregation
			const villageAggMap = new Map<
				string,
				{
					villageName: string;
					routeName: string;
					orderCount: number;
					customerSet: Set<number>;
					totalQty: number;
					totalSalesAmount: number;
				}
			>();

			// Salesperson Performance Aggregation
			const salespersonAggMap = new Map<
				string,
				{
					salesPersonName: string;
					userUid: string;
					orderCount: number;
					customerSet: Set<number>;
					totalQty: number;
					totalSalesAmount: number;
					routeSet: Set<string>;
				}
			>();

			// Time Trend Aggregation (by Date YYYY-MM-DD)
			const dailyTrendMap = new Map<
				string,
				{
					date: string;
					orders: number;
					sales: number;
					totalPieces: number;
					productsMap: Map<
						number,
						{
							id: number;
							name: string;
							category: string;
							unit: string;
							price: number;
							totalQty: number;
							totalAmount: number;
							orderCount: number;
						}
					>;
				}
			>();

			for (const o of matchingOrders) {
				const orderAmount = Number(o.total_amount || 0);
				totalSalesAmount += orderAmount;

				const orderDateObj = o.created_at ? new Date(o.created_at) : new Date();
				const dateKey = orderDateObj.toISOString().substring(0, 10);

				const trend = dailyTrendMap.get(dateKey) || {
					date: dateKey,
					orders: 0,
					sales: 0,
					totalPieces: 0,
					productsMap: new Map(),
				};
				trend.orders += 1;
				trend.sales += orderAmount;
				dailyTrendMap.set(dateKey, trend);

				const custId = o.customer_id || 0;
				const custName = o.customer?.name || "Walk-in Customer";
				const custPhone = o.customer?.phone || "—";
				const custAddress = o.customer?.address || "—";
				const custCode = o.customer?.customer_code || `CUST-${o.customer_id}`;

				if (o.customer_id) {
					uniqueCustomerSet.add(o.customer_id);
				}

				// Extract village & route
				const routeInfo = o.customer_id
					? customerRouteMap.get(o.customer_id)
					: null;
				const routeName = routeInfo?.routeName || "Unassigned Route";

				// Extract village from address string if available
				let villageName = "General Village";
				if (custAddress && custAddress.includes(",")) {
					const parts = custAddress.split(",");
					villageName = parts[0].trim() || "General Village";
				} else if (custAddress && custAddress.trim()) {
					villageName = custAddress.trim();
				}

				uniqueRouteSet.add(routeName);
				uniqueVillageSet.add(villageName);

				// Salesperson resolution
				const spName =
					staffMap.get(o.user_uid?.toLowerCase())?.name ||
					(o.user_uid === ctx.user?.id
						? ctx.user?.name || "Sales Agent"
						: "Sales Team");

				// Update Customer Aggregation
				if (o.customer_id) {
					const cAgg = customerAggMap.get(o.customer_id) || {
						id: o.customer_id,
						name: custName,
						code: custCode,
						phone: custPhone,
						address: custAddress,
						village: villageName,
						route: routeName,
						salesPerson: spName,
						orderCount: 0,
						totalQty: 0,
						totalAmount: 0,
						firstOrderDate: orderDateObj,
						lastOrderDate: orderDateObj,
					};
					cAgg.orderCount += 1;
					cAgg.totalAmount += orderAmount;
					if (!cAgg.firstOrderDate || orderDateObj < cAgg.firstOrderDate) {
						cAgg.firstOrderDate = orderDateObj;
					}
					if (!cAgg.lastOrderDate || orderDateObj > cAgg.lastOrderDate) {
						cAgg.lastOrderDate = orderDateObj;
					}
					customerAggMap.set(o.customer_id, cAgg);
				}

				// Update Route Aggregation
				const rAgg = routeAggMap.get(routeName) || {
					routeName,
					orderCount: 0,
					customerSet: new Set<number>(),
					totalQty: 0,
					totalSalesAmount: 0,
					productQtyMap: new Map<string, number>(),
				};
				rAgg.orderCount += 1;
				rAgg.totalSalesAmount += orderAmount;
				if (o.customer_id) rAgg.customerSet.add(o.customer_id);

				// Update Village Aggregation (scoped by route so duplicate village names across different routes are not collapsed)
				const vKey = `${routeName}:::${villageName}`;
				const vAgg = villageAggMap.get(vKey) || {
					villageName,
					routeName,
					orderCount: 0,
					customerSet: new Set<number>(),
					totalQty: 0,
					totalSalesAmount: 0,
				};
				vAgg.orderCount += 1;
				vAgg.totalSalesAmount += orderAmount;
				if (o.customer_id) vAgg.customerSet.add(o.customer_id);

				// Update Salesperson Aggregation
				const spKey = o.user_uid || spName;
				const spAgg = salespersonAggMap.get(spKey) || {
					salesPersonName: spName,
					userUid: o.user_uid || "—",
					orderCount: 0,
					customerSet: new Set<number>(),
					totalQty: 0,
					totalSalesAmount: 0,
					routeSet: new Set<string>(),
				};
				spAgg.orderCount += 1;
				spAgg.totalSalesAmount += orderAmount;
				spAgg.routeSet.add(routeName);
				if (o.customer_id) spAgg.customerSet.add(o.customer_id);

				// Process Order Items
				const items = o.orderItems || [];
				let orderTotalQty = 0;

				for (const item of items) {
					const qty = Number(item.quantity || 0);
					const price = Number(item.price || 0);
					const lineAmount = qty * price;
					orderTotalQty += qty;
					totalItemsSoldQuantity += qty;

					const pId = item.product_id || 0;
					const pName = item.product?.name || `Product #${pId}`;
					const pCategory = item.product?.category || "General";
					const pUnit = item.product?.unit || "Pcs";

					// Add to Product Aggregation
					if (pId > 0) {
						const pAgg = productAggMap.get(pId) || {
							id: pId,
							name: pName,
							category: pCategory,
							unit: pUnit,
							price,
							orderCount: 0,
							uniqueCustomerSet: new Set<number>(),
							totalQty: 0,
							totalSalesAmount: 0,
						};
						pAgg.orderCount += 1;
						pAgg.totalQty += qty;
						pAgg.totalSalesAmount += lineAmount;
						if (o.customer_id) pAgg.uniqueCustomerSet.add(o.customer_id);
						productAggMap.set(pId, pAgg);
					}

					trend.totalPieces += qty;
					if (pId > 0) {
						const dp = trend.productsMap.get(pId) || {
							id: pId,
							name: pName,
							category: pCategory,
							unit: pUnit,
							price,
							totalQty: 0,
							totalAmount: 0,
							orderCount: 0,
						};
						dp.totalQty += qty;
						dp.totalAmount += lineAmount;
						dp.orderCount += 1;
						trend.productsMap.set(pId, dp);
					}

					// Route Top Product tracking
					const currentProductQty = rAgg.productQtyMap.get(pName) || 0;
					rAgg.productQtyMap.set(pName, currentProductQty + qty);

					// Detailed Order CSV Row
					detailedOrderLines.push({
						orderId: o.id,
						orderRef: `ORD-${o.id}`,
						orderDate: orderDateObj.toLocaleDateString(),
						orderTime: orderDateObj.toLocaleTimeString(),
						salesPerson: spName,
						customerId: o.customer_id || "—",
						customerName: custName,
						customerPhone: custPhone,
						village: villageName,
						route: routeName,
						productId: pId,
						productName: pName,
						category: pCategory,
						quantity: qty,
						unit: pUnit,
						unitPrice: price,
						lineAmount,
						orderTotal: orderAmount,
						orderStatus: o.status || "confirmed",
						paymentStatus: o.finance_status || "pending_collection",
					});
				}

				rAgg.totalQty += orderTotalQty;
				vAgg.totalQty += orderTotalQty;
				spAgg.totalQty += orderTotalQty;

				if (o.customer_id && customerAggMap.has(o.customer_id)) {
					const cObj = customerAggMap.get(o.customer_id)!;
					cObj.totalQty += orderTotalQty;
				}

				routeAggMap.set(routeName, rAgg);
				villageAggMap.set(vKey, vAgg);
				salespersonAggMap.set(spKey, spAgg);
			}

			// Format aggregated arrays
			const customerList = Array.from(customerAggMap.values()).sort(
				(a, b) => b.totalAmount - a.totalAmount,
			);

			const productList = Array.from(productAggMap.values())
				.map((p) => ({
					...p,
					uniqueCustomerCount: p.uniqueCustomerSet.size,
				}))
				.sort((a, b) => b.totalQty - a.totalQty);

			const mostSellingProducts = [...productList].sort(
				(a, b) => b.totalQty - a.totalQty,
			);
			const highestRevenueProducts = [...productList].sort(
				(a, b) => b.totalSalesAmount - a.totalSalesAmount,
			);
			const leastSellingProducts = [...productList]
				.filter((p) => p.totalQty > 0)
				.sort((a, b) => a.totalQty - b.totalQty);

			const routeList = Array.from(routeAggMap.values())
				.map((r) => {
					let topProduct = "None";
					let topQty = 0;
					for (const [pName, q] of r.productQtyMap.entries()) {
						if (q > topQty) {
							topQty = q;
							topProduct = pName;
						}
					}
					return {
						routeName: r.routeName,
						orderCount: r.orderCount,
						customerCount: r.customerSet.size,
						totalQty: r.totalQty,
						totalSalesAmount: r.totalSalesAmount,
						avgOrderValue:
							r.orderCount > 0
								? Math.round(r.totalSalesAmount / r.orderCount)
								: 0,
						topProduct,
					};
				})
				.sort((a, b) => b.totalSalesAmount - a.totalSalesAmount);

			const villageList = Array.from(villageAggMap.values())
				.map((v) => ({
					villageName: v.villageName,
					routeName: v.routeName,
					orderCount: v.orderCount,
					customerCount: v.customerSet.size,
					totalQty: v.totalQty,
					totalSalesAmount: v.totalSalesAmount,
				}))
				.sort((a, b) => b.totalSalesAmount - a.totalSalesAmount);

			const salespersonList = Array.from(salespersonAggMap.values())
				.map((s) => ({
					salesPersonName: s.salesPersonName,
					userUid: s.userUid,
					orderCount: s.orderCount,
					customerCount: s.customerSet.size,
					totalQty: s.totalQty,
					totalSalesAmount: s.totalSalesAmount,
					avgOrderValue:
						s.orderCount > 0
							? Math.round(s.totalSalesAmount / s.orderCount)
							: 0,
					routesCoveredCount: s.routeSet.size,
				}))
				.sort((a, b) => b.totalSalesAmount - a.totalSalesAmount);

			const dailyTrend = Array.from(dailyTrendMap.values())
				.map((d) => ({
					date: d.date,
					orders: d.orders,
					sales: d.sales,
					totalPieces: d.totalPieces || 0,
					products: Array.from(d.productsMap.values()).sort(
						(a, b) => b.totalQty - a.totalQty,
					),
				}))
				.sort((a, b) => b.date.localeCompare(a.date));

			const totalOrders = matchingOrders.length;
			const uniqueCustomers = uniqueCustomerSet.size;
			const avgOrderValue =
				totalOrders > 0 ? Math.round(totalSalesAmount / totalOrders) : 0;
			const avgItemsPerOrder =
				totalOrders > 0
					? Math.round((totalItemsSoldQuantity / totalOrders) * 10) / 10
					: 0;

			return {
				period: {
					startDate: input.startDate || "All Time",
					endDate: input.endDate || "Present",
				},
				overall: {
					totalOrders,
					uniqueCustomers,
					totalSalesAmount,
					totalItemsSoldQuantity,
					avgOrderValue,
					avgItemsPerOrder,
					routesCovered: uniqueRouteSet.size,
					villagesCovered: uniqueVillageSet.size,
				},
				allProductsSold: productList,
				mostSellingProducts,
				highestRevenueProducts,
				leastSellingProducts,
				routeList,
				villageList,
				customerList,
				salespersonList,
				dailyTrend,
				detailedOrderLines,
			};
		}),
});
