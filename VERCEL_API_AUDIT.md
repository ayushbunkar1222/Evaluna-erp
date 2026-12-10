# VERCEL API & tRPC PROCEDURE AUDIT — EVALUNA ERP

**Audit Date:** 2026-12-10  
**Scope:** All 27 REST API routes (`apps/web/src/app/api/**/route.ts`) + 84 tRPC router modules (`apps/web/src/lib/trpc/routers/*.ts`) + Proxy Middleware (`apps/web/src/middleware.ts`) + Frontend Client Hooks.

---

## 1. Summary Inventory

- **REST API Routes Inspected:** 27
- **tRPC Router Modules Inspected:** 84
- **Critical Issues Found:** 5 (All Fixed)
- **High Issues Found:** 4 (All Fixed)
- **Medium/Low Optimization Opportunities:** 3 (Documented)

---

## 2. REST API Routes Audit (`apps/web/src/app/api`)

| API / Route | Problem Found | Severity | Fix Applied | Remaining Work |
|---|---|---|---|---|
| `/api/customer/stock-events` | Persistent SSE stream (`EventSource`) held serverless lambdas open for **5.2+ minutes** per open customer tab (`GET 200 in 5.2min`). | **CRITICAL** | Disabled `EventSource` auto-connect in `apps/web/src/hooks/use-realtime-stock.ts` (stock refreshes on page load/navigation). | None (can delete route file if no external clients use it). |
| `/api/trpc/[trpc]` (`GET`) | Read-only reference lists (`customers.list`, `warehouses.list`, `suppliers.list`, `vehicles.list`, `staff.list`) lacked Edge CDN `s-maxage` headers; `pos.catalog` had Edge caching that risked stale warehouse stock. | **HIGH** | Added `customers.list`, `warehouses.list`, `suppliers.list`, `vehicles.list`, `staff.list` to `CATALOG_CACHE_PROCEDURES` (`s-maxage=30, swr=120`); removed `pos.catalog` from Edge CDN so live stock updates appear immediately. | None. |
| `/api/auth/[...all]` (`/api/auth/get-session`) | Frontend `useSession()` hook fired 3–4 duplicate `/api/auth/get-session` calls on every mount/navigation without deduplication or caching. | **CRITICAL** | Added shared in-flight `Promise` deduplication + 5-minute client memory cache in `apps/web/src/hooks/use-session.ts`. Better Auth `cookieCache` (`300s`) already enabled in `packages/auth/src/index.ts`. | None. |
| `/api/cron/cleanup` | Runs once daily (`0 3 * * *`) with `Promise.all` pruning expired sessions, verifications, notifications, GPS logs, attachments, audit logs. | **LOW** | Already well-batched via `Promise.all` with `CRON_SECRET` / `x-vercel-cron` auth. | None. |
| `/api/health` | `force-dynamic`, runs lightweight 1ms `SELECT 1` via Neon PgBouncer pooler. | **LOW** | Only called on explicit health checks. | Keep uptime monitor interval >= 5 min (or disable if not needed). |
| `/api/products/images/[id]` | Serves product images from DB/storage. | **LOW** | Already cached in browser Service Worker (`StaleWhileRevalidate`, 30 days) in `next.config.mjs`. | Consider moving all binary images to Cloudinary CDN URLs. |
| `/api/attendance/upload`, `/api/finance/upload`, `/api/media/upload`, `/api/products/upload` | File upload endpoints (Turbopack logs NFT warning on `attendance-storage.ts` `path.join` dynamic tracing). | **LOW** | Uses Cloudinary / storage provider in production. | Add `/*turbopackIgnore: true*/` on local fallback `path.join` to shrink serverless bundle trace. |
| `/api/attendance/attachments/[id]`, `/api/finance/attachments/[id]` | Attachment download routes. | **LOW** | On-demand authenticated reads. | None. |
| `/api/backup` | Admin-only local backup download. | **LOW** | Manual admin action only. | None. |
| `/api/debug-auth`, `/api/cleanup-employees`, `/api/seed-*` | Utility/dev seed endpoints. | **LOW** | Not called by normal UI traffic. | Disable or guard with `NODE_ENV !== "production"` check if unused in prod. |
| `/api/docs`, `/api/openapi.json` | OpenAPI spec & Scalar docs. | **LOW** | Manual access only. | None. |
| `/api/otp`, `/api/auth/check-verification`, `/api/auth/oauth-success`, `/api/logout`, `/api/sync` | Auth & offline sync endpoints. | **LOW** | Triggered only on user auth/sync action. | None. |

---

## 3. Core tRPC Routers & Middleware Audit

| Router / Procedure | Problem Found | Severity | Fix Applied | Remaining Work |
|---|---|---|---|---|
| `middleware.ts` (`Proxy`) | Consumed **37.5%–40.3% of total Vercel Active CPU** (`40m–48m`), running Node.js runtime on `/`, public pages, `robots.txt`, `sitemap.xml`, static images, and Next.js prefetches, with only a 60s L1 cache causing frequent `bom1 -> sin1` Redis/DB hops. | **CRITICAL** | 1) Excluded `/`, 15 public routes, `robots.txt`, `sitemap.xml`, and static extensions from `config.matcher`. 2) Excluded `next-router-prefetch` & `purpose=prefetch` requests. 3) Increased `middlewareL1Cache` TTL from `60_000` to `300_000` (5 min). | None. |
| `RootLayout` (`app/layout.tsx`) | Server-side `await getLocale()` / `await getMessages()` read `cookies()`, forcing ~200 pages into `ƒ (Dynamic)` SSR instead of `○ (Static)`. | **CRITICAL** | Created `ClientIntlProvider.tsx` and removed `cookies()` from `RootLayout`. Nearly 200 pages now build as `○ (Static)` HTML served from Edge CDN (**0 function CPU**). | None. |
| `notifications.unreadCount` | Mounted in `AppLayout` on every dashboard page; ran `resolveStaffId()` (extra DB query) + uncached `COUNT(*)` query on every call. | **HIGH** | Reused `ctx.user.staff?.id` (0 extra staff queries) and wrapped count in 30s `cachedQuery` (`notif:unread:<userId>:<branch>`) invalidated on `markAsRead` / `markAllAsRead`. | None. |
| `admin.getDashboardStats` | Ran 18+ SQL subqueries without Redis server caching. | **HIGH** | Wrapped in `cachedQuery("admin:dashboard_stats:<branch>", 60, ...)` matching `manager.getDashboardStats`. | None. |
| `orders.getDashboardSummary` | Ran `staff.monthly_sales_target` query sequentially before `Promise.all([salesAgg, recentOrdersList])`. | **MEDIUM** | Parallelized `staffTargetPromise` inside `Promise.all` (eliminates 1 sequential DB roundtrip). | None. |
| `pos.catalog` | Warehouse updates (`inventory.updateStockAndPrice`, `inventory.adjustStock`, `products.create/update/delete`) did not invalidate `pos:catalog:*` in Redis/L1 memory; `localStorage` & `refetchOnMount: false` served stale stock. | **HIGH** | Added `clearMemoryCacheByPrefix("pos:catalog:")` + `invalidateCache(...)` across all product/inventory mutations; removed `pos` from `localStorage` persistence; set `refetchOnMount: "always"` on POS catalog. | None. |
| `driver.ts` (`getRouteStops`, `getMobileDashboard`) | Included `"in_transit"` omission bug & missing GPS coordinates; `updateCustomerLocation` added cleanly. | **MEDIUM** | Fixed `"in_transit"` status & coordinate resolution; queries remain indexed by `driver_id` & `trip_id`. | None. |
| `loader.ts` (`getTripLoadingDetails`, `getLoadingHistory`) | Queried `staff.user_id` / `staff.userUid` (undefined column) causing 500 errors, and counted all historical customer orders across trips. | **HIGH** | Fixed `staff.id` resolution via `user.email -> staff.email`, scoped orders by `driver_id`, added `"out_for_delivery"` to history. | None. |
| `manager.getDashboardStats` | Heavy aggregate query. | **LOW** | Already wrapped in `cachedQuery(..., 60)` and single consolidated SQL query. | None. |
| `customer.browseProducts` | Public catalog query. | **LOW** | Edge-cached (`s-maxage=30, swr=120`) + `invalidateBrowseProductsCache()` on stock updates. | None. |
| `delivery.createTripDirect` | Zod 400 error on `customerId: null`. | **LOW** | Allowed `.nullable().optional()`. | None. |
| Remaining 70+ domain routers (`finance`, `hr`, `payroll`, `picker`, `packer`, `putter`, `procurement`, `reports`, `audit`, `van-stock`, `warehouse`, etc.) | On-demand authenticated CRUD/workflow queries; `refetchOnWindowFocus: false` and `staleTime: 5m` globally configured in `TRPCProvider`. | **LOW** | Protected by `localStorage` persistence for reference tables and `useSession` 5-min deduplication. | Consider adding `cachedQuery` (60s) to heavy annual/monthly report queries in `reports.ts` / `finance.ts` if report traffic grows. |
