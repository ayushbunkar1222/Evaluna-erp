import {
	billingInvoices,
	branches,
	companies,
	plans,
	purchases,
	suppliers,
	user,
} from "@evaluna/db/schema";
import { count, desc, eq, sql, sum } from "drizzle-orm";
import { z } from "zod";
import { invalidateCache } from "@/lib/cache/redis-cache";
import { db } from "@/lib/db";
import { router, superadminProcedure } from "../init";

export const superadminRouter = router({
	getDashboardStats: superadminProcedure.query(async () => {
		const [
			totalCompaniesResult,
			activeCompaniesResult,
			totalUsersResult,
			totalBranchesResult,
			revenueResult,
		] = await Promise.all([
			db.select({ count: count() }).from(companies),
			db
				.select({ count: count() })
				.from(companies)
				.where(eq(companies.status, "active")),
			db.select({ count: count() }).from(user),
			db.select({ count: count() }).from(branches),
			db
				.select({ total: sum(billingInvoices.amount) })
				.from(billingInvoices)
				.where(eq(billingInvoices.status, "paid")),
		]);

		return {
			totalCompanies: totalCompaniesResult[0].count,
			activeCompanies: activeCompaniesResult[0].count,
			totalUsers: totalUsersResult[0].count,
			totalBranches: totalBranchesResult[0].count,
			revenue: Number.parseFloat(revenueResult[0].total || "0"),
			monthlyGrowth: "0%",
		};
	}),

	getCompanies: superadminProcedure.query(async () => {
		return db.select().from(companies).orderBy(desc(companies.created_at));
	}),

	createCompany: superadminProcedure
		.input(z.object({ name: z.string(), address: z.string().optional() }))
		.mutation(async ({ input }) => {
			const result = await db
				.insert(companies)
				.values({
					name: input.name,
					address: input.address,
				})
				.returning();
			return result[0];
		}),

	getPlans: superadminProcedure.query(async () => {
		return db.select().from(plans).orderBy(plans.price);
	}),

	getBillingStats: superadminProcedure.query(async () => {
		const [suppliersCount, outstandingDues, totalProcured] = await Promise.all([
			db.select({ count: count() }).from(suppliers),
			db.select({ total: sum(suppliers.outstanding_balance) }).from(suppliers),
			db.select({ total: sum(purchases.total_amount) }).from(purchases),
		]);

		const mrr = Number.parseFloat(outstandingDues[0]?.total || "0");
		const acv = Number.parseFloat(totalProcured[0]?.total || "0");
		const activeTenants = suppliersCount[0]?.count || 0;

		return {
			mrr,
			acv,
			activeTenants,
		};
	}),

	getBillingInvoices: superadminProcedure.query(async () => {
		const rows = await db
			.select({
				id: purchases.id,
				grnNumber: purchases.grn_number,
				supplierName: suppliers.name,
				totalAmount: purchases.total_amount,
				paymentStatus: purchases.payment_status,
				createdAt: purchases.created_at,
			})
			.from(purchases)
			.leftJoin(suppliers, eq(purchases.supplier_id, suppliers.id))
			.orderBy(desc(purchases.created_at))
			.limit(50);

		return rows.map((r) => ({
			id: r.grnNumber || `BILL-${r.id}`,
			company: r.supplierName || "Unknown Supplier",
			amount: `₹${Number.parseFloat(r.totalAmount || "0").toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
			status: r.paymentStatus ? r.paymentStatus.toUpperCase() : "UNPAID",
			date: r.createdAt
				? new Date(r.createdAt).toISOString().split("T")[0]
				: "N/A",
		}));
	}),

	getSystemHealth: superadminProcedure.query(async () => {
		return {
			cpuUsage: 0,
			memoryUsage: 0,
			databaseLatency: "0ms",
			storageUsed: "0 GB",
			serverStatus: "Online",
			uptime: "0%",
		};
	}),

	completePipelineOrdersBeforeDate: superadminProcedure
		.input(
			z.object({
				beforeDate: z
					.string()
					.regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format"),
			}),
		)
		.mutation(async ({ input }) => {
			const cutoff = new Date(`${input.beforeDate}T00:00:00.000Z`);
			const now = new Date();

			const summary = await db.transaction(async (tx) => {
				const updatedPickLists = await tx.execute<{ id: number }>(sql`
					UPDATE pick_lists pl
					SET status = 'completed',
						completed_at = COALESCE(pl.completed_at, ${now})
					FROM orders o
					WHERE pl.order_id = o.id
						AND o.created_at < ${cutoff}
						AND o.status NOT IN ('cancelled', 'suspended')
						AND pl.status NOT IN ('completed', 'cancelled')
					RETURNING pl.id
				`);

				const updatedPackLists = await tx.execute<{ id: number }>(sql`
					UPDATE pack_lists pk
					SET status = 'completed'
					FROM pick_lists pl
					JOIN orders o ON pl.order_id = o.id
					WHERE pk.pick_list_id = pl.id
						AND o.created_at < ${cutoff}
						AND o.status NOT IN ('cancelled', 'suspended')
						AND pk.status != 'completed'
					RETURNING pk.id
				`);

				const updatedPackages = await tx.execute<{ id: number }>(sql`
					UPDATE packages pkg
					SET status = 'loaded'
					FROM orders o
					WHERE pkg.order_id = o.id
						AND o.created_at < ${cutoff}
						AND o.status NOT IN ('cancelled', 'suspended')
						AND pkg.status != 'loaded'
					RETURNING pkg.id
				`);

				const updatedStops = await tx.execute<{ id: number }>(sql`
					UPDATE trip_stops ts
					SET status = 'delivered',
						arrival_time = COALESCE(ts.arrival_time, ${now}),
						departure_time = COALESCE(ts.departure_time, ${now})
					FROM delivery_trips dt
					WHERE ts.trip_id = dt.id
						AND dt.created_at < ${cutoff}
						AND ts.status NOT IN ('delivered', 'skipped', 'failed')
					RETURNING ts.id
				`);

				const updatedTrips = await tx.execute<{ id: number }>(sql`
					UPDATE delivery_trips
					SET status = 'completed',
						updated_at = ${now}
					WHERE created_at < ${cutoff}
						AND status NOT IN ('completed', 'cancelled')
					RETURNING id
				`);

				const updatedOrders = await tx.execute<{ id: number }>(sql`
					UPDATE orders
					SET status = 'delivered',
						driver_collected_at = COALESCE(driver_collected_at, ${now}),
						finance_status = CASE
							WHEN finance_status = 'pending_collection' OR finance_status IS NULL THEN 'driver_collected'
							ELSE finance_status
						END
					WHERE created_at < ${cutoff}
						AND status NOT IN ('cancelled', 'suspended')
					RETURNING id
				`);

				return {
					pickListsCompleted: updatedPickLists.length,
					packListsCompleted: updatedPackLists.length,
					packagesLoaded: updatedPackages.length,
					tripStopsDelivered: updatedStops.length,
					tripsCompleted: updatedTrips.length,
					ordersDelivered: updatedOrders.length,
				};
			});

			await invalidateCache(
				"admin:dashboard_stats:all",
				"admin:dashboard_stats:1",
			);

			return summary;
		}),
});
