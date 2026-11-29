import { pool } from "./packages/db/src/client";
import { packages, staff, orders, customers } from "@evaluna/db/schema";
import { eq, desc, and, or, isNotNull, inArray, gte, lte, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { parseDateFilterRange } from "./apps/web/src/lib/utils";

async function test() {
  const db = drizzle(pool);
  const { fromDate, toDate } = parseDateFilterRange("2026-11-28", "2026-11-28");
  console.log("fromDate:", fromDate, "toDate:", toDate);
  const targetDateCol = sql`COALESCE(${packages.packed_at}, ${packages.created_at})`;
  const conditions = [
    or(
      isNotNull(packages.packed_at),
      inArray(packages.status, [
        "packed",
        "ready_for_dispatch",
        "ready_for_loading",
        "checked",
        "loaded",
        "dispatched",
        "in_transit",
        "delivered",
        "completed",
      ])
    ),
  ];
  if (fromDate) conditions.push(gte(targetDateCol, fromDate));
  if (toDate) conditions.push(lte(targetDateCol, toDate));

  try {
    const rawResults = await db
      .select({
        orderId: packages.order_id,
        packedBy: staff.name,
        status: packages.status,
        packedAt: packages.packed_at,
        createdAt: packages.created_at,
        packageNumber: packages.package_number,
        customerId: orders.customer_id,
        customerName: customers.name,
      })
      .from(packages)
      .leftJoin(staff, eq(packages.packed_by, staff.id))
      .leftJoin(orders, eq(packages.order_id, orders.id))
      .leftJoin(customers, eq(orders.customer_id, customers.id))
      .where(and(...conditions))
      .orderBy(desc(targetDateCol), desc(packages.id))
      .limit(500);
    console.log("Query success! rows:", rawResults.length);
  } catch (err: any) {
    console.error("Drizzle Error Message:", err.message);
    console.error("Drizzle Query:", err.query);
    console.error("Drizzle Params:", err.params);
  } finally {
    process.exit();
  }
}
test();
