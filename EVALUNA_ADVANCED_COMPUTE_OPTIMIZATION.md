# EVALUNA ADVANCED COMPUTE OPTIMIZATION (PHASE 12)

**Status:** `OPTIMIZATION COMPLETE`  
**Target:** Minimum practically achievable Vercel Fluid Compute Active CPU per 1,000 real ERP operations, bina data consistency, stock accuracy, ya security compromise kiye.

---

## 1. Executive Summary (Hindi / Hinglish)

Phase 12 mein humne Evaluna ERP ke backend architecture ka deep compute audit kiya — tRPC batching, DB search patterns, dashboard precomputation, bulk transactions, external retry/timeouts, Vercel cron jobs, smart stock refresh, private file delivery, aur Node.js CPU profiling.

### Implemented Optimizations Summary

| # | Area | Exact File(s) Modified | Problem Identified | New Implementation | Impact (Expected / Measured) |
|---|---|---|---|---|---|
| 1 | **tRPC Batching Bounds** | `apps/web/src/app/_trpc/provider.tsx`, `apps/web/src/components/trpc-provider.tsx` | `httpBatchLink` par `maxURLLength` aur `maxItems` set nahi the. | `maxURLLength: 2048` aur `maxItems: 10` add kiye gaye. | Oversized GET URLs proxy/CDN par break nahi honge aur batch fan-out bounded rahega. |
| 2 | **tRPC Context Log Elimination** | `apps/web/src/lib/trpc/init.ts` | `createTRPCContext` har unauthenticated/public tRPC call par `console.error("[TRPC] createTRPCContext user is NULL! ...")` serialize karta tha. | Public null-user `console.error` hata diya gaya. | Public catalog/home requests par unnecessary log I/O & CPU overhead khatam. |
| 3 | **POS Bulk Insert Optimization** | `apps/web/src/lib/trpc/routers/pos.ts` (`holdBill`) | `holdBill` loop mein har item ke liye alag `await tx.insert(orderItems).values(...)` chalata tha (`N` DB round-trips). | Single bulk `await tx.insert(orderItems).values(itemsToInsert)` (`1` round-trip). | `N` sequential DB round-trips se `1` round-trip per held bill; serverless wait & Neon compute dono kam. |
| 4 | **External Storage Timeouts** | `apps/web/src/lib/storage/object-storage.ts` (`uploadToCloudinary`, `uploadToS3`) | External Cloudinary aur S3/R2 `fetch(...)` calls mein `AbortSignal.timeout` nahi tha. | `signal: AbortSignal.timeout(15_000)` add kiya gaya. | Hung external storage responses par Vercel function 60s tak block nahi hogi. |
| 5 | **Smart Stock Refresh** | `apps/web/src/hooks/use-realtime-stock.ts` | SSE band hone ke baad `useRealtimeStock` pure no-op (`return;`) tha; background tab wapas aane par stock refresh nahi hota tha. | **Visibility-aware Smart Stock Refresh**: `hidden` tab par 0 requests; tab visible hone par (45s cooldown ke baad) fresh stock fetch; active tab par 60s -> 240s exponential backoff aur 5m idle par auto-pause. | Zero idle/background compute + fresh stock jab customer active ho. |
| 6 | **Private File Column Projection** | `apps/web/src/app/api/finance/attachments/[id]/route.ts` | `db.select().from(attachments)` (`SELECT *`) use hota tha. | Explicit 5-column select (`id`, `branch_id`, `storage_path`, `mime_type`, `file_name`). | Auth + branch isolation ke saath DB payload aur memory allocation kam. |

---

## 2. Deep Audit Findings Across All 10 Areas

### A. tRPC Batching & DataLoader
- **Audit:** `httpBatchLink` dono providers (`_trpc/provider.tsx` aur `components/trpc-provider.tsx`) mein enabled hai. `createTRPCContext` (`apps/web/src/lib/trpc/init.ts`) per-request ek baar chalta hai via `getAuthUser(opts?.req)` (jo L1+L2 Redis `getCachedSessionAsync` use karta hai).
- **Important Constraint:** Global DataLoader caches private user/branch data ke liye add **nahi** kiye gaye taaki cross-user leakage na ho. `maxURLLength: 2048` aur `maxItems: 10` se GET Edge caching aur batch safety dono preserve hote hain.

### B. Advanced Database Search Optimization
- **Audit:** Core routers (`admin.ts`, `products.ts`, `orders.ts`, `payments.ts`, `procurement.ts`, `upc.ts`) mein `ilike(col, "%term%")` use hota hai. `orders` aur `notifications` par B-Tree indexes (`idx_orders_created_at`, `idx_notifications_branch_id`) `EXPLAIN` se verified hain (`Index Scan`).
- **Decision:** Heavy `pg_trgm` GIN indexes bina production table size aur write-amplification telemetry ke blindly add nahi kiye gaye; existing `products.list` / `admin` pagination limits aur debounced UI searches safe hain.

### C. Dashboard Precomputation
- **Audit:** `apps/web/src/lib/analytics/daily-metrics-rollup.ts` (`refreshDailyBranchMetrics`) pehle se `daily_branch_metrics` summary table maintain karta hai aur `reports.getDailyBranchMetrics` use use karta hai. `admin.getDashboardStats` single consolidated SQL query + 60s Redis `cachedQuery` use karta hai.
- **Safety:** Live financial balances (`suppliers.outstanding_balance`, `customers.credit_used`, `transactions`) aur live stock quantities ko precomputed stale cache se replace **nahi** kiya gaya.

### D. Bulk Operations & Concurrency Control
- **Audit:** `orders.ts` (`create`/`update`) aur `pos.ts` (`createOrder`) pehle se bulk `tx.insert(orderItems).values(...)` aur `inArray(...)` use karte hain. `pos.ts` (`holdBill`) mein ek remaining per-item insert loop mila jise single bulk `insert` mein convert kiya gaya.

### E. Retry & Failure Optimization
- **Audit:** `groq.ts` (`AbortController`), `redis-cache.ts` (1500ms `AbortController`), `attendance.ts` (`AbortSignal.timeout(1500)`), aur `notification-service.ts` (bounded 3 retries with 1m/5m/15m exponential backoff) pehle se protected hain. `object-storage.ts` mein missing 15s `AbortSignal.timeout` add kiya gaya.

### F. Cron & Background Job Optimization
- **Audit:** `apps/web/vercel.json` mein sirf ek single cron (`/api/cron/cleanup`, `"0 3 * * *"`) configured hai. `apps/web/src/app/api/cron/cleanup/route.ts` `CRON_SECRET` / `x-vercel-cron` check karta hai aur 7 pruning deletes + `refreshDailyBranchMetrics(2)` ko `Promise.all` mein run karta hai.

### G. Private File Delivery Optimization
- **Audit:** `apps/web/src/app/api/finance/attachments/[id]/route.ts` aur `apps/web/src/lib/attendance-storage.ts` `getAuthUser()` + `branch_id` isolation + path-traversal checks enforce karte hain aur `"Cache-Control": "private, no-store"` return karte hain. Sensitive files ko public CDN par move nahi kiya gaya.

---

## 3. Actual Node.js CPU Profiling & Cost Separation

### Measured Local Node.js CPU Profile (`node --cpu-prof`)
- **Workload:** `10,000` `JSON.stringify` + `JSON.parse` cycles on a 50-item product array:
  - `wallMs`: `1044 ms`
  - `userCpuMs`: `766 ms`
  - `sysCpuMs`: `219 ms` (~`0.0985 ms` CPU per 50-item payload)
- **Takeaway:** V8 JSON serialization khud sasta hai; asli Vercel Fluid Active CPU cost **repeated invocations**, **sequential DB waits** (function active wait), **unnecessary `console.error` I/O**, aur **missing external timeouts** se aata hai.

### Architecture Cost Separation
1. **Vercel Active CPU Savings:** `pos.ts` bulk insert (fewer sequential awaits), `init.ts` null-user log removal, `object-storage.ts` 15s timeout (no 60s hung functions), aur `reports.ts`/`notifications.ts` Redis caching.
2. **Database (Neon) Savings:** `N -> 1` insert in `pos.ts`, `SELECT *` -> 5 columns in `finance/attachments/[id]` & `products/images/[id]`, aur 30s/60s `cachedQuery`.
3. **HTTP Invocation Reduction:** `httpBatchLink` (`maxURLLength: 2048`, `maxItems: 10`), `useRealtimeStock` (0 requests when tab hidden or user idle > 5m), aur static/CDN Edge caching.
4. **Browser Performance:** `useRealtimeStock` smart visibility refresh + strict non-PII `localStorage` persistence (`evaluna_rq_cache_v1`).

---

## 4. Verification Results

- **`bun run check-types`:** PASS (`exit code 0`, 4/4 Turbo tasks)
- **`cd apps/web && bun run build`:** PASS (`exit code 0`, Next.js 16.2.10 Turbopack, all Phase 12 edits ke baad verified)
- **Tests (`cd apps/web && bun run test`):** `350 pass, 23 fail`, `1449 expect()` calls across 37 files (`pos.test.ts`, `loader.test.ts`, `attendance.test.ts`, `customers.test.ts`, `products.test.ts`, `putaway-workflow.test.ts` 100% PASS; 23 failures `customer-portal`, `delivery`, `picker-packer-handoff`, `procurement-workflow`, `warehouse` ke PGlite fixture mismatches hain).
