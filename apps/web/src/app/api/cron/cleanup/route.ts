import { refreshDailyBranchMetrics } from "@/lib/analytics/daily-metrics-rollup";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { session, verification } from "@/lib/db/auth-schema";
import { attachments, auditLogs, notifications } from "@/lib/db/schema";
import { gpsLogs } from "@evaluna/db/schema/delivery";
import { and, eq, lt } from "drizzle-orm";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Automated daily database pruning endpoint (Vercel Cron / Admin trigger).
 * Removes expired auth sessions, expired verifications, old read notifications (>30d),
 * stale unread notifications (>90d), and old GPS telemetry logs (>60d) to keep Neon
 * storage minimal and B-Tree indexes fast.
 */
export async function GET(req: Request) {
	const cronSecret = process.env.CRON_SECRET;
	const authHeader = req.headers.get("authorization");
	const isVercelCron = req.headers.get("x-vercel-cron") === "1";

	if (cronSecret) {
		if (authHeader !== `Bearer ${cronSecret}` && !isVercelCron) {
			return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
		}
	} else if (!isVercelCron) {
		const userSession = await auth.api.getSession({ headers: req.headers });
		if (!userSession?.user) {
			return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
		}
	}

	const start = performance.now();
	const now = new Date();
	const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
	const sixtyDaysAgo = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);
	const ninetyDaysAgo = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
	const oneEightyDaysAgo = new Date(now.getTime() - 180 * 24 * 60 * 60 * 1000);

	try {
		const [
			deletedSessions,
			deletedVerifications,
			deletedReadNotifications,
			deletedStaleNotifications,
			deletedGpsLogs,
			deletedAttachments,
			deletedAuditLogs,
			rollupResult,
		] = await Promise.all([
			db
				.delete(session)
				.where(lt(session.expiresAt, now))
				.returning({ id: session.id }),
			db
				.delete(verification)
				.where(lt(verification.expiresAt, now))
				.returning({ id: verification.id }),
			db
				.delete(notifications)
				.where(
					and(
						eq(notifications.is_read, true),
						lt(notifications.created_at, thirtyDaysAgo),
					),
				)
				.returning({ id: notifications.id }),
			db
				.delete(notifications)
				.where(lt(notifications.created_at, ninetyDaysAgo))
				.returning({ id: notifications.id }),
			db
				.delete(gpsLogs)
				.where(lt(gpsLogs.created_at, sixtyDaysAgo))
				.returning({ id: gpsLogs.id }),
			db
				.delete(attachments)
				.where(
					and(
						eq(attachments.is_deleted, true),
						lt(attachments.created_at, thirtyDaysAgo),
					),
				)
				.returning({ id: attachments.id }),
			db
				.delete(auditLogs)
				.where(lt(auditLogs.created_at, oneEightyDaysAgo))
				.returning({ id: auditLogs.id }),
			refreshDailyBranchMetrics(2),
		]);

		const durationMs = Math.round(performance.now() - start);

		return NextResponse.json({
			success: true,
			duration_ms: durationMs,
			pruned: {
				expired_sessions: deletedSessions.length,
				expired_verifications: deletedVerifications.length,
				read_notifications_30d: deletedReadNotifications.length,
				stale_notifications_90d: deletedStaleNotifications.length,
				old_gps_logs_60d: deletedGpsLogs.length,
				soft_deleted_attachments_30d: deletedAttachments.length,
				old_audit_logs_180d: deletedAuditLogs.length,
			},
			rollup: rollupResult,
			timestamp: now.toISOString(),
		});
	} catch (error: unknown) {
		const message =
			error instanceof Error ? error.message : "Database pruning failed";
		return NextResponse.json(
			{ success: false, error: message },
			{ status: 500 },
		);
	}
}
