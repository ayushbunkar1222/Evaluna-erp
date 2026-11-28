import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { sql } from "drizzle-orm";

export const dynamic = "force-dynamic";

/**
 * Lightweight Warmup & Health-check endpoint.
 * Runs a 1ms `SELECT 1` query via Neon PgBouncer Pooler.
 * Keeps connection warm during business hours and provides uptime monitoring.
 */
export async function GET() {
	const start = performance.now();
	try {
		await db.execute(sql`SELECT 1`);
		const duration = Math.round(performance.now() - start);

		return NextResponse.json({
			status: "healthy",
			database: "connected",
			pooler: "neon-pgbouncer",
			latency_ms: duration,
			region: process.env.VERCEL_REGION || "sin1",
			timestamp: new Date().toISOString(),
		});
	} catch (error: any) {
		return NextResponse.json(
			{
				status: "unhealthy",
				error: error.message || "Database ping failed",
				timestamp: new Date().toISOString(),
			},
			{ status: 503 },
		);
	}
}
