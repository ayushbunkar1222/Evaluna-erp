# ADVANCED PERFORMANCE CHANGELOG — EVALUNA ERP

Is document mein Phase 1 Security Verification fixes aur Phase 2 Performance Optimizations ke saare exact file changes darj hain.

---

## 1. Security & Cache Isolation Fixes

### `apps/web/src/app/api/trpc/[trpc]/route.ts`
- **Change:** `CATALOG_CACHE_PROCEDURES` se `customers.list`, `staff.list`, `suppliers.list`, `vehicles.list`, aur `warehouses.list` hata diye gaye.
- **Kyun:** Authenticated/PII ERP data ko Vercel Edge CDN par publicly cache nahi kiya ja sakta tha.
- **CPU / Speed Impact:** Public catalog procedures ab bhi Edge-cached hain (0 server CPU on hit), jabki private data 100% user-isolated hai.

### `apps/web/src/app/_trpc/provider.tsx`
- **Change:** Broad `PERSISTABLE_QUERY_ROOTS` ko replace karke strict non-PII allowlist `PERSISTABLE_QUERY_PATHS` (`categories.list`, `branches.list`, `delivery.listRoutes`, `customer.browseProducts`, `discounts.listDailyOffers`, `slabPricing.getByProductId`, `barcodes.listByProduct`) lagayi gayi.
- **Kyun:** `localStorage` (`evaluna_rq_cache_v1`) mein sirf safe reference/catalog data persist ho, kisi customer ya staff ka private data nahi.

### `apps/web/src/components/shared/logout-modal.tsx`
- **Change:** Logout handler mein `clearClientSessionCache()` aur `localStorage.removeItem("evaluna_rq_cache_v1")` add kiya gaya.
- **Kyun:** Account switch ya logout par purane user ka session ya query cache browser mein na bache.

### `apps/web/src/hooks/use-session.ts`
- **Change:** `isSessionCacheValid()` add kiya gaya jo `expiresAt` check karta hai, aur failed auth/error par client cache clear karta hai.
- **Kyun:** Expired session par stale authenticated state na dikhe aur concurrent calls deduplicate rahein.

### `apps/web/vercel.json`
- **Change:** Edge bot redirect ko `/((?!robots\\.txt|api/).*)` par scope kiya gaya aur `curl/`, `wget/`, `okhttp` User-Agent patterns hataye gaye.
- **Kyun:** `/robots.txt` redirect loop aur legitimate `/api/*` webhooks/health checks block hone se bachana.

---

## 2. Phase 2 Server CPU, DB & Latency Optimizations

### `apps/web/src/lib/trpc/routers/notifications.ts`
- **Change:**
  - `unreadCount`, `markAsRead`, aur `markAllAsRead` mein redundant `staff` table lookup hatakar seedhe `ctx.user.staff?.id` reuse kiya gaya.
  - `unreadCount` ko 30-second `cachedQuery` (`notif:unread:${ctx.user.id}:${input.branch_id ?? "all"}`) mein wrap kiya gaya aur mutations par cache invalidate kiya gaya.
- **Kyun:** Har dashboard navigation/bell render par extra DB query aur Fluid Active CPU bachane ke liye.

### `apps/web/src/lib/trpc/routers/orders.ts`
- **Change:** `getDashboardSummary` mein `staffTargetPromise` ko baaki dashboard queries ke saath `Promise.all` mein parallel kiya gaya.
- **Kyun:** Sequential DB wait time kam karne ke liye, jisse serverless execution duration ghatti hai.

### `apps/web/src/lib/trpc/routers/reports.ts`
- **Change:** `getSalesReport` aur `getGstReport` ko 60-second `cachedQuery` (`reports:sales:...`, `reports:gst:...`) mein wrap kiya gaya aur `.limit(1000)` add kiya gaya.
- **Kyun:** Repeated heavy SQL aggregations aur unbounded row scans ko rokne ke liye.

### `apps/web/src/app/api/products/images/[id]/route.ts`
- **Change:**
  - `SELECT *` ki jagah explicit 5-column projection (`id`, `storage_path`, `file_name`, `mime_type`, `file_data`) lagayi gayi.
  - DB/disk fallback image responses par `CDN-Cache-Control` aur `Vercel-CDN-Cache-Control` (`public, max-age=31536000, immutable`) headers add kiye gaye.
- **Kyun:** DB payload kam karne aur product images ko Vercel Edge CDN se serve karke repeat function invocations khatam karne ke liye.
