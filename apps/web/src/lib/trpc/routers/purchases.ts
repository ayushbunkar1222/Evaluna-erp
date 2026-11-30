import {
	approvals,
	branchInventory,
	products,
	purchaseItems,
	purchaseReturnItems,
	purchaseReturns,
	purchases,
	receivingInspections,
	stockLedger,
	suppliers,
} from "@evaluna/db/schema";
import { desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { purchaseSchema } from "@/lib/validation/purchase";
import { protectedProcedure, router } from "../init";

export const purchasesRouter = router({
	create: protectedProcedure
		.input(purchaseSchema)
		.mutation(async ({ input, ctx }) => {
			const {
				items,
				id,
				createdAt,
				updatedAt,
				supplierId,
				total,
				...purchaseData
			} = input;

			const grn = `GRN-${Math.floor(10000 + Math.random() * 90000)}`;
			const poNumber = `PO-${Date.now().toString().slice(-6)}-${Math.floor(1000 + Math.random() * 9000)}`;

			const newPurchase = await db
				.insert(purchases)
				.values({
					...purchaseData,
					branch_id: ctx.user.branchId ?? 1,
					po_number: poNumber,
					supplier_id: Number.parseInt(supplierId, 10),
					total_amount: total.toString(),
					user_uid: ctx.user.id,
					status: "pending_finance",
					receiving_status: "pending",
					invoice_status: "pending",
					grn_number: grn,
					amount_paid: "0",
					payment_status: "unpaid",
				})
				.returning();

			if (newPurchase[0] && items) {
				const rawItemIds = items
					.map((item) => Number.parseInt(item.productId, 10))
					.filter((id) => !Number.isNaN(id));
				const resolvedIdMap = new Map<number, number>();

				if (rawItemIds.length > 0) {
					const existingProds = await db
						.select({ id: products.id })
						.from(products)
						.where(inArray(products.id, rawItemIds));
					const validSet = new Set(existingProds.map((p) => p.id));
					const missing = rawItemIds.filter((id) => !validSet.has(id));

					if (missing.length > 0) {
						const mappedInv = await db
							.select({
								id: branchInventory.id,
								productId: branchInventory.product_id,
							})
							.from(branchInventory)
							.where(inArray(branchInventory.id, missing));
						for (const row of mappedInv) {
							resolvedIdMap.set(row.id, row.productId);
						}
					}
				}

				// Insert purchase items (batch)
				await db.insert(purchaseItems).values(
					items.map((item) => {
						const rawId = Number.parseInt(item.productId, 10);
						const finalProdId = resolvedIdMap.get(rawId) ?? rawId;
						return {
							...item,
							purchase_id: newPurchase[0].id,
							product_id: finalProdId,
							price: item.price.toString(),
						};
					}),
				);

				// Note: Stock ledger entries must ONLY be posted when goods are inspected and accepted at warehouse receiving, NOT upon issuing a purchase order.

				// Increase supplier outstanding balance
				const supplier = await db.query.suppliers.findFirst({
					where: eq(suppliers.id, Number.parseInt(supplierId, 10)),
				});
				if (supplier) {
					const newBalance =
						Number.parseFloat(supplier.outstanding_balance || "0") + total;
					await db
						.update(suppliers)
						.set({ outstanding_balance: newBalance.toString() })
						.where(eq(suppliers.id, supplier.id));
				}
			}

			return newPurchase[0];
		}),

	list: protectedProcedure
		.input(
			z.object({
				limit: z.number().min(1).max(100).default(10),
				cursor: z.number().nullish(),
			}),
		)
		.query(async ({ input }) => {
			const limit = input.limit ?? 10;
			const cursor = input.cursor ?? null;

			const items = await db.query.purchases.findMany({
				limit: limit + 1,
				offset: cursor ? cursor * limit : 0,
				with: {
					supplier: true,
				},
			});

			let nextCursor: typeof cursor | undefined;
			if (items.length > limit) {
				items.pop();
				nextCursor = (cursor ?? 0) + 1;
			}
			return {
				items,
				nextCursor,
			};
		}),

	get: protectedProcedure
		.input(z.object({ id: z.number() }))
		.query(async ({ input }) => {
			const purchase = await db.query.purchases.findFirst({
				where: eq(purchases.id, input.id),
				with: {
					purchaseItems: true,
					supplier: true,
				},
			});
			return purchase;
		}),

	processReturn: protectedProcedure
		.input(
			z.object({
				purchase_id: z.number(),
				items: z.array(
					z.object({
						product_id: z.number(),
						quantity: z.number(),
						refund_amount: z.number(),
					}),
				),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			const purchase = await db.query.purchases.findFirst({
				where: eq(purchases.id, input.purchase_id),
			});
			if (!purchase) throw new Error("Purchase not found");

			const totalRefund = input.items.reduce(
				(acc, curr) => acc + curr.refund_amount,
				0,
			);

			const [newReturn] = await db
				.insert(purchaseReturns)
				.values({
					purchase_id: purchase.id,
					supplier_id: purchase.supplier_id,
					total_amount: totalRefund.toString(),
					status: "processed",
					user_uid: ctx.user.id,
				})
				.returning();

			for (const item of input.items) {
				await db.insert(purchaseReturnItems).values({
					return_id: newReturn.id,
					product_id: item.product_id,
					quantity: item.quantity,
					refund_amount: item.refund_amount.toString(),
				});

				// Deduct from inventory
				const inv = await db.query.branchInventory.findFirst({
					where: eq(branchInventory.product_id, item.product_id),
				});
				if (inv) {
					const newStock = Math.max(0, inv.in_stock - item.quantity);
					await db
						.update(branchInventory)
						.set({ in_stock: newStock })
						.where(eq(branchInventory.id, inv.id));

					await db.insert(stockLedger).values({
						product_id: item.product_id,
						transaction_type: "out",
						quantity: item.quantity,
						unit_cost: "0", // Should calculate
						total_cost: item.refund_amount.toString(),
					});
				}
			}

			// Decrease supplier outstanding balance
			const supplier = await db.query.suppliers.findFirst({
				where: eq(suppliers.id, purchase.supplier_id),
			});
			if (supplier) {
				const newBalance =
					Number.parseFloat(supplier.outstanding_balance || "0") - totalRefund;
				await db
					.update(suppliers)
					.set({ outstanding_balance: newBalance.toString() })
					.where(eq(suppliers.id, supplier.id));
			}

			return newReturn;
		}),

	getDashboardStats: protectedProcedure.query(async ({ ctx }) => {
		const todayStart = new Date();
		todayStart.setHours(0, 0, 0, 0);

		const res: any = await ctx.db.execute(sql`
			SELECT
				COUNT(*) FILTER (WHERE created_at >= ${todayStart.toISOString()}::timestamp)::int AS pos_today,
				COUNT(*) FILTER (WHERE status IN ('pending', 'pending_approval'))::int AS pending_approval,
				COALESCE((
					SELECT SUM(pi.quantity)::int
					FROM purchase_items pi
					JOIN purchases p2 ON pi.purchase_id = p2.id
					WHERE p2.status IN ('pending', 'pending_approval')
				), 0)::int AS incoming_inventory,
				(SELECT COUNT(*)::int FROM suppliers) AS supplier_contacts
			FROM purchases
		`);

		const row = Array.isArray(res) ? res[0] : res.rows?.[0];

		return {
			posToday: Number(row?.pos_today || 0),
			pendingApproval: Number(row?.pending_approval || 0),
			incomingInventory: Number(row?.incoming_inventory || 0),
			supplierContacts: Number(row?.supplier_contacts || 0),
		};
	}),

	getAnalytics: protectedProcedure.query(async ({ ctx }) => {
		const [activePurchases, suppliersCountRes, inspections, lowStockItems] =
			await Promise.all([
				ctx.db.query.purchases.findMany({
					columns: {
						id: true,
						supplier_id: true,
						total_amount: true,
						status: true,
						created_at: true,
					},
					with: {
						supplier: {
							columns: {
								id: true,
								name: true,
							},
						},
					},
					orderBy: (p, { asc }) => [asc(p.created_at)],
				}),
				ctx.db.select({ count: sql<number>`count(*)::int` }).from(suppliers),
				ctx.db.query.receivingInspections.findMany({
					columns: {
						purchase_id: true,
						created_at: true,
					},
				}),
				ctx.db.query.branchInventory.findMany({
					where: sql`${branchInventory.in_stock} <= 10`,
					columns: {
						in_stock: true,
					},
					with: {
						product: {
							columns: {
								name: true,
								sku: true,
							},
						},
					},
				}),
			]);

		const nonCancelledPurchases = activePurchases.filter(
			(p) => p.status !== "cancelled",
		);
		const totalSpend = nonCancelledPurchases.reduce(
			(acc, p) => acc + Number(p.total_amount || 0),
			0,
		);
		const openPOsCount = nonCancelledPurchases.filter(
			(p) => p.status === "pending" || p.status === "pending_approval",
		).length;

		// Lead times
		let totalLeadTimeMs = 0;
		let leadTimeCount = 0;
		for (const insp of inspections) {
			const purchase = activePurchases.find((p) => p.id === insp.purchase_id);
			if (purchase && purchase.created_at && insp.created_at) {
				const diff =
					new Date(insp.created_at).getTime() -
					new Date(purchase.created_at).getTime();
				if (diff > 0) {
					totalLeadTimeMs += diff;
					leadTimeCount++;
				}
			}
		}
		const avgLeadTimeDays =
			leadTimeCount > 0
				? Number(
						(totalLeadTimeMs / leadTimeCount / (1000 * 60 * 60 * 24)).toFixed(
							1,
						),
					)
				: 0;

		// Monthly Outlay Trend (last 6 months)
		const monthlyDataMap: Record<string, number> = {};
		const now = new Date();
		const monthNames = [
			"Jan",
			"Feb",
			"Mar",
			"Apr",
			"May",
			"Jun",
			"Jul",
			"Aug",
			"Sep",
			"Oct",
			"Nov",
			"Dec",
		];

		const last6Months: { monthKey: string; label: string; amount: number }[] =
			[];
		for (let i = 5; i >= 0; i--) {
			const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
			const monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
			const label = `${monthNames[d.getMonth()]} ${d.getFullYear()}`;
			monthlyDataMap[monthKey] = 0;
			last6Months.push({ monthKey, label, amount: 0 });
		}

		for (const p of nonCancelledPurchases) {
			if (p.created_at) {
				const d = new Date(p.created_at);
				const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
				if (key in monthlyDataMap) {
					monthlyDataMap[key] += Number(p.total_amount || 0);
				}
			}
		}

		const outlayTrend = last6Months.map((m) => ({
			label: m.label,
			amount: Number(monthlyDataMap[m.monthKey].toFixed(2)),
		}));

		// Supplier metrics
		const supplierSpendMap: Record<
			number,
			{ name: string; spend: number; poCount: number }
		> = {};
		for (const p of nonCancelledPurchases) {
			const sId = p.supplier_id;
			if (sId) {
				if (!supplierSpendMap[sId]) {
					supplierSpendMap[sId] = {
						name: p.supplier?.name || `Supplier ${sId}`,
						spend: 0,
						poCount: 0,
					};
				}
				supplierSpendMap[sId].spend += Number(p.total_amount || 0);
				supplierSpendMap[sId].poCount++;
			}
		}

		const suppliersMetric = Object.entries(supplierSpendMap)
			.map(([id, data]) => ({
				id: Number(id),
				name: data.name,
				spend: Number(data.spend.toFixed(2)),
				poCount: data.poCount,
			}))
			.sort((a, b) => b.spend - a.spend)
			.slice(0, 5);

		const onTimeRate =
			nonCancelledPurchases.length > 0
				? Number(
						((inspections.length / nonCancelledPurchases.length) * 100).toFixed(1),
					)
				: 100;

		return {
			totalSpend,
			activeSuppliersCount: Number(suppliersCountRes[0]?.count || 0),
			openPOsCount,
			avgLeadTimeDays,
			outlayTrend,
			suppliersMetric,
			onTimeRate,
			lowStockCount: lowStockItems.length,
			lowStockItems: lowStockItems.map((item) => ({
				productName: item.product?.name || "Unknown",
				sku: item.product?.sku || "N/A",
				inStock: item.in_stock,
			})),
		};
	}),

	delete: protectedProcedure
		.input(z.object({ id: z.number() }))
		.mutation(async ({ input }) => {
			await db
				.delete(purchaseItems)
				.where(eq(purchaseItems.purchase_id, input.id));
			await db.delete(purchases).where(eq(purchases.id, input.id));
			return { id: input.id };
		}),

	getProductRateHistory: protectedProcedure
		.input(z.object({ productId: z.number() }))
		.query(async ({ input }) => {
			const rows = await db
				.select({
					purchaseId: purchases.id,
					poNumber: purchases.po_number,
					createdAt: purchases.created_at,
					supplierName: suppliers.name,
					unitRate: purchaseItems.price,
					quantity: purchaseItems.quantity,
				})
				.from(purchaseItems)
				.innerJoin(purchases, eq(purchaseItems.purchase_id, purchases.id))
				.leftJoin(suppliers, eq(purchases.supplier_id, suppliers.id))
				.where(eq(purchaseItems.product_id, input.productId))
				.orderBy(desc(purchases.created_at), desc(purchases.id))
				.limit(3);

			return rows.map((r) => ({
				purchaseId: r.purchaseId,
				poNumber: r.poNumber || `PO-${r.purchaseId}`,
				createdAt: r.createdAt,
				supplierName: r.supplierName || "Supplier",
				unitRate: Number(r.unitRate || 0),
				quantity: Number(r.quantity || 0),
			}));
		}),
});
