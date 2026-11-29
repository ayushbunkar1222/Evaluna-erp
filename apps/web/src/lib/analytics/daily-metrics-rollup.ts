import { db } from "@/lib/db";
import { sql } from "drizzle-orm";

/**
 * Recomputes and upserts pre-aggregated daily branch metrics from `orders`
 * for the last `lookbackDays` days (default 2: yesterday + today).
 * Runs in a single PostgreSQL INSERT ... ON CONFLICT DO UPDATE statement.
 */
export async function refreshDailyBranchMetrics(
	lookbackDays = 2,
): Promise<{ daysProcessed: number }> {
	const safeDays = Math.max(1, Math.min(365, Math.floor(lookbackDays)));
	const sinceDate = new Date();
	sinceDate.setUTCHours(0, 0, 0, 0);
	sinceDate.setUTCDate(sinceDate.getUTCDate() - safeDays);

	await db.execute(sql`
		INSERT INTO daily_branch_metrics (
			branch_id,
			metric_date,
			total_orders,
			completed_orders,
			cancelled_orders,
			total_revenue,
			total_discount,
			total_tax,
			updated_at
		)
		SELECT
			branch_id,
			TO_CHAR(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS metric_date,
			COUNT(*)::int AS total_orders,
			COUNT(*) FILTER (WHERE status IN ('completed', 'confirmed', 'delivered'))::int AS completed_orders,
			COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled_orders,
			COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total_amount ELSE 0 END), 0) AS total_revenue,
			COALESCE(SUM(CASE WHEN status != 'cancelled' THEN discount_amount ELSE 0 END), 0) AS total_discount,
			COALESCE(SUM(CASE WHEN status != 'cancelled' THEN COALESCE(cgst_amount, 0) + COALESCE(sgst_amount, 0) + COALESCE(igst_amount, 0) ELSE 0 END), 0) AS total_tax,
			NOW() AS updated_at
		FROM orders
		WHERE created_at >= ${sinceDate}
			AND branch_id IS NOT NULL
		GROUP BY branch_id, TO_CHAR(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD')
		ON CONFLICT (branch_id, metric_date)
		DO UPDATE SET
			total_orders = EXCLUDED.total_orders,
			completed_orders = EXCLUDED.completed_orders,
			cancelled_orders = EXCLUDED.cancelled_orders,
			total_revenue = EXCLUDED.total_revenue,
			total_discount = EXCLUDED.total_discount,
			total_tax = EXCLUDED.total_tax,
			updated_at = NOW()
	`);

	return { daysProcessed: safeDays };
}
