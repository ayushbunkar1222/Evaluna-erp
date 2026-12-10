# VERCEL OPTIMIZATION CHANGELOG — EVALUNA ERP

All code-level optimizations implemented and verified in the repository to minimize Vercel Fluid Active CPU across `sin1` (Singapore) and `bom1` (Mumbai):

1. **`apps/web/src/components/ClientIntlProvider.tsx`** *(Created)* & **`apps/web/src/app/layout.tsx`** *(Modified)*
   - Removed server-side `getLocale()` / `getMessages()` (`cookies()` call) from `RootLayout`.
   - Added `ClientIntlProvider` (`timeZone="Asia/Kolkata"`) to resolve `en`/`hi` locale from cookies on the client.
   - **Impact:** Converted ~200 pages (including `/`, `/login`, `/signup`, `/products`, `/pricing`, `/privacy`, `/terms`, and dashboard shells) from `ƒ (Dynamic)` to `○ (Static)` HTML served from Vercel Edge CDN with **0 `function` CPU**.

2. **`apps/web/src/middleware.ts`** *(Modified)*
   - Updated `config.matcher` to exclude `/`, 15 public marketing/catalog routes, `robots.txt`, `sitemap.xml`, `offline.html`, `api/og`, `api/products/images`, `api/customer/stock-events`, and all static asset extensions (`.jpg`, `.png`, `.svg`, `.webp`, `.ico`, `.woff2`, etc.).
   - Added `missing: [{ type: "header", key: "next-router-prefetch" }, { type: "header", key: "purpose", value: "prefetch" }]` so Next.js background link prefetches do not boot Node.js middleware.
   - Increased `middlewareL1Cache` TTL from `60_000` (1 min) to `300_000` (5 min) to align with Redis (`300s`) and Better Auth `cookieCache` (`300s`), reducing cross-region `bom1 -> sin1` lookups.

3. **`apps/web/vercel.json`** *(Modified)* & **`apps/web/src/app/robots.ts`** *(Modified)*
   - Added a free Edge-level `redirects` rule in `vercel.json` matching 45+ AI scrapers (`GPTBot`, `ClaudeBot`, `Bytespider`, `CCBot`, `PerplexityBot`), SEO crawlers (`AhrefsBot`, `SemrushBot`, `MJ12bot`, `PetalBot`), HTTP libraries (`python-requests`, `Go-http-client`, `curl/`, `scrapy`), and headless browsers (`HeadlessChrome`, `Playwright`, `Puppeteer`) -> redirects at Vercel's Edge Router to `/robots.txt` (**0 `function` & 0 `middleware` CPU**).
   - Added `disallow: ["/"]` rules for AI/SEO bots in `robots.ts` while keeping Google Search (`Googlebot`) allowed.

4. **`apps/web/src/hooks/use-session.ts`** *(Modified)*
   - Added shared in-flight request deduplication (`inFlightSessionRequest`) and a **5-minute (`300_000ms`)** client memory cache (`cachedSessionData`).
   - Eliminates 3–4 duplicate `GET /api/auth/get-session` function invocations per page load/navigation.

5. **`apps/web/src/hooks/use-realtime-stock.ts`** *(Modified)*
   - Disabled persistent `EventSource("/api/customer/stock-events")` SSE connections that kept serverless functions open for 5.2+ minutes per idle customer tab.

6. **`apps/web/src/app/_trpc/provider.tsx`** *(Modified)*
   - Added `dehydrate`/`hydrate` `localStorage` persistence (`evaluna_rq_cache_v1`, 15-min TTL, 2MB cap) for static/reference queries (`categories`, `branches`, `delivery`, `customer`, `customers`, `warehouses`, `suppliers`, `vehicles`, `staff`, `discounts`) so `F5` reloads render in 0ms without hitting Vercel.
   - Kept `pos` excluded from `localStorage` persistence so live POS stock/prices stay accurate.

7. **`apps/web/src/app/api/trpc/[trpc]/route.ts`** *(Modified)*
   - Expanded `CATALOG_CACHE_PROCEDURES` (`s-maxage=30, stale-while-revalidate=120`) to include `customers.list`, `warehouses.list`, `suppliers.list`, `vehicles.list`, and `staff.list`.
   - Removed `pos.catalog` from Edge CDN caching so Warehouse stock/price updates reflect immediately on POS.

8. **`apps/web/src/lib/trpc/routers/admin.ts`**, **`notifications.ts`**, **`orders.ts`**, **`inventory.ts`**, **`products.ts`** *(Modified)*
   - `admin.getDashboardStats`: Wrapped 18+ SQL subqueries in 60s `cachedQuery`.
   - `notifications.unreadCount`: Reused `ctx.user.staff?.id` (skipping redundant `staff` DB query) + added 30s `cachedQuery` with invalidation on `markAsRead`/`markAllAsRead`.
   - `orders.getDashboardSummary`: Parallelized `staff.monthly_sales_target` query inside `Promise.all`.
   - `inventory.ts` & `products.ts`: Added `pos:catalog:*` and `products:dashboard_stats` cache invalidation on stock/price/product mutations.
