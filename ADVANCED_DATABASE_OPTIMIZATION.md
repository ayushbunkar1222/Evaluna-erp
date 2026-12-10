# ADVANCED DATABASE OPTIMIZATION — EVALUNA ERP

**तारीख:** 2026-12-10  
**Database Engine:** PostgreSQL (Neon Serverless Pooler / PgBouncer, `packages/db/src/schema*.ts`)  
**ORM:** Drizzle ORM `^0.45.2`

---

## 1. Existing Index Coverage Audit

`packages/db/src/schema.ts` व सब-स्कीमा (`delivery.ts`, `van-stock.ts`, `procurement.ts`, `putaway.ts`, `rbac.ts`, `auth-schema.ts`) में पहले से ही व्यापक B-Tree इंडेक्स मौजूद हैं:
- **`orders`:** `idx_orders_created_at`, `idx_orders_customer_id`, `idx_orders_branch_id`, `idx_orders_status`, `idx_orders_branch_status`, `idx_orders_branch_created_at`, `idx_orders_customer_created_at`, `idx_orders_status_created_at`, `idx_orders_user_uid`, `idx_orders_payment_method_id`
- **`notifications`:** `idx_notifications_user_read`, `idx_notifications_branch_id`, `idx_notifications_created_at`
- **`branch_inventory`:** `idx_branch_inv_branch_product`
- **`transactions` / `stock_ledger` / `purchases`:** `branch_id`, `created_at`, `status`, `type`, `product_id` पर अलग और कंपोजिट इंडेक्स मौजूद हैं।

*निष्कर्ष:* अनावश्यक डुप्लीकेट इंडेक्स जोड़ने की आवश्यकता नहीं है — मौजूदा इंडेक्स सेट उत्पादन स्तर पर पर्याप्त है।

---

## 2. Read-Only `EXPLAIN` Verification Results

लाइव डेटाबेस स्कीमा पर सुरक्षित read-only `EXPLAIN` चलाने पर प्राप्त प्लान:

1. **Orders Query (`WHERE branch_id = 1 ORDER BY created_at DESC LIMIT 50`):**
   - Plan: `Limit (cost=0.27..2.81 rows=50 width=31) -> Index Scan Backward using idx_orders_created_at on orders (cost=0.27..23.03 rows=449 width=31) Filter: (branch_id = 1)`
   - **Result:** **0 Sequential Scans** — इंडेक्स स्कैन का उपयोग हो रहा है।

2. **Notifications Unread Query (`WHERE is_read = false AND branch_id = 1 LIMIT 50`):**
   - Plan: `Limit (cost=0.15..32.92 rows=46 width=4) -> Index Scan using idx_notifications_branch_id on notifications (cost=0.15..32.92 rows=46 width=4) Index Cond: (branch_id = 1) Filter: (NOT is_read)`
   - **Result:** **0 Sequential Scans** — `idx_notifications_branch_id` इंडेक्स का उपयोग हो रहा है।

---

## 3. Query & Payload Optimizations Applied in Phase 2

1. **`notifications.unreadCount` (`apps/web/src/lib/trpc/routers/notifications.ts`):**
   - **पहले:** हर कॉल पर `resolveStaffId(db, ctx.user.email)` अलग से `staff` टेबल क्वेरी करता था + `COUNT(*)` बिना कैश के चलता था।
   - **अब:** `ctx.user.staff?.id` सीधे reuse किया जाता है (0 अतिरिक्त DB क्वेरी) + 30s `cachedQuery` जोड़ा गया।
2. **`orders.getDashboardSummary` (`apps/web/src/lib/trpc/routers/orders.ts`):**
   - **पहले:** `staff.monthly_sales_target` क्वेरी `Promise.all` से पहले sequentially चलती थी।
   - **अब:** `staffTargetPromise` को `Promise.all` के अंदर parallelized किया गया।
3. **`reports.getSalesReport` & `reports.getGstReport` (`apps/web/src/lib/trpc/routers/reports.ts`):**
   - **पहले:** बिना `.limit()` और बिना `cachedQuery` के पूरे ऐतिहासिक ऑर्डर्स व नेस्टेड `orderItems` खींच रहे थे।
   - **अब:** दोनों पर `limit: 1000` (unbounded scan रोकथाम) और 60s `cachedQuery` (`branch_id + startDate + endDate` scoped) जोड़ा गया।
4. **`/api/products/images/[id]` (`apps/web/src/app/api/products/images/[id]/route.ts`):**
   - **पहले:** `db.select().from(attachments)` (`SELECT *`) से पूरी रो आती थी।
   - **अब:** केवल आवश्यक 5 कॉलम (`id`, `storage_path`, `file_name`, `mime_type`, `file_data`) सेलेक्ट किए जा रहे हैं।
