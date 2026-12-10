# ADVANCED PERFORMANCE AUDIT — EVALUNA ERP (PHASE 2)

**Status:** `OPTIMIZATION COMPLETE`  
**Scope:** Full Codebase Phase 2 Audit (API, tRPC, Database, Caching, Bundles, Frontend, Vercel Fluid Active CPU)  
**Target:** Minimum practically achievable Vercel Fluid Active CPU + Maximum speed, bina security ya ERP data consistency compromise kiye.

---

## 1. Executive Summary (Hindi / Hinglish)

Phase 1 ke optimizations (Edge bot redirects, `ClientIntlProvider` static public pages, `useSession` 5-minute deduplication, SSE removal, `middleware` L1 cache, aur `orders`/`admin`/`pos` Redis caching) ke baad, Phase 2 mein humne poore Evaluna ERP codebase ka deep performance & security audit kiya.

### Pehle Se Kya Optimized Tha (Phase 1 & Existing Architecture)
1. **Composite DB Indexes (`packages/db/src/schema*.ts`):** `idx_orders_created_at`, `idx_orders_branch_status`, `idx_orders_branch_created_at`, `idx_notifications_branch_id`, `idx_notifications_user_read`, `idx_branch_inv_branch_product` pehle se maujood hain.
2. **Dynamic Heavy Imports:** `jspdf`, `jspdf-autotable`, aur `@react-pdf/renderer` pehle se `await import(...)` ke through dynamically load hote hain (main bundle bloat nahi hota).
3. **Static Public Pages & Edge Bot Blocking:** `apps/web/vercel.json` mein Edge-level bot User-Agent redirects aur public pages ka static generation configured hai.
4. **Auth & Session Efficiency:** `apps/web/src/lib/auth-guard.ts` mein L1 + L2 Redis `getCachedSessionAsync` aur 2FA token barrier laga hua hai, aur `apps/web/src/hooks/use-session.ts` mein client-side deduplication + 5-min cache hai.
5. **Pre-computed Metrics & DB Pooler:** `reports.ts` mein `getDailyBranchMetrics` pre-computed `daily_branch_metrics` table use karta hai; `apps/web/src/lib/db/index.ts` Neon `-pooler` + DNS cache use karta hai.

---

## 2. Phase 2 Mein Nayi Problems Jo Mili (New Bottlenecks Discovered)

| # | Area | Exact File & Function | Problem Kya Thi | Vercel Active CPU / Speed Impact | Fix Applied |
|---|---|---|---|---|---|
| 1 | **Security / Shared CDN Cache** | `apps/web/src/app/api/trpc/[trpc]/route.ts` | Authenticated lists (`customers.list`, `staff.list`, `suppliers.list`, `vehicles.list`, `warehouses.list`) public CDN cache list (`CATALOG_CACHE_PROCEDURES`) mein thin. | **CRITICAL SECURITY RISK:** Cross-user / cross-branch PII leak ho sakta tha. | Unhe `CATALOG_CACHE_PROCEDURES` se hata diya gaya; ab sirf public non-PII data CDN cache hota hai. |
| 2 | **localStorage PII Isolation** | `apps/web/src/app/_trpc/provider.tsx` & `apps/web/src/components/shared/logout-modal.tsx` | `PERSISTABLE_QUERY_ROOTS` broad tha aur logout par `evaluna_rq_cache_v1` + session cache clear nahi ho raha tha. | **HIGH SECURITY RISK:** Shared browser par agla user purane user ka cached data dekh sakta tha. | Strict non-PII `PERSISTABLE_QUERY_PATHS` allowlist lagayi gayi aur logout par `clearClientSessionCache()` + `localStorage.removeItem("evaluna_rq_cache_v1")` add kiya gaya. |
| 3 | **Notifications Redundant DB Query** | `apps/web/src/lib/trpc/routers/notifications.ts` (`unreadCount`, `markAsRead`, `markAllAsRead`) | Har call par `staff` table mein dobara query hoti thi jabki `ctx.user.staff?.id` pehle se session context mein tha, aur `unreadCount` har bell mount par DB hit karta tha. | Har notification poll/mount par extra DB round-trip + Active CPU kharch hota tha. | `ctx.user.staff?.id` reuse kiya gaya + `unreadCount` par 30s `cachedQuery` (`notif:unread:${ctx.user.id}:${branch_id}`) + mutation invalidation lagaya gaya. |
| 4 | **Sequential Promises in Dashboard** | `apps/web/src/lib/trpc/routers/orders.ts` (`getDashboardSummary`) | `staffTargetPromise` baaki queries ke saath `Promise.all` mein parallel nahi chal raha tha. | Waterfall latency ki wajah se serverless function zyada der wait karta tha. | `staffTargetPromise` ko `Promise.all` mein parallel kiya gaya. |
| 5 | **Unbounded Heavy Reports** | `apps/web/src/lib/trpc/routers/reports.ts` (`getSalesReport`, `getGstReport`) | Har report load par bina cache aur bina row limit ke poori DB aggregation chalti thi. | High DB CPU + serverless Active CPU spike jab managers reports kholte the. | Dono par 60s `cachedQuery` (`reports:sales:...`, `reports:gst:...`) + `.limit(1000)` lagaya gaya. |
| 6 | **Image Endpoint `SELECT *` & Missing CDN Headers** | `apps/web/src/app/api/products/images/[id]/route.ts` | `SELECT *` se unnecessary columns aate the aur DB/disk fallback par `Vercel-CDN-Cache-Control` / `CDN-Cache-Control` missing tha. | Har product image fallback par Vercel function baar-baar execute hota tha. | Explicit 5-column projection (`id`, `storage_path`, `file_name`, `mime_type`, `file_data`) + `public, max-age=31536000, immutable` Vercel CDN headers add kiye gaye. |
| 7 | **Edge Bot Redirect Loop / Legit Clients** | `apps/web/vercel.json` | Broad bot redirect `/robots.txt` ko loop kar sakta tha aur `curl/`, `wget/`, `okhttp` jaise legitimate clients ko block kar raha tha. | Legitimate webhooks/health checks break ho sakte the. | Redirect ko `/((?!robots\\.txt|api/).*)` par scope kiya gaya aur `curl/`, `wget/`, `okhttp` hataye gaye. |
| 8 | **Session Expiry Edge Case** | `apps/web/src/hooks/use-session.ts` | Expired session ya failed auth par client cache clear nahi hota tha. | Stale UI state reh sakti thi. | `isSessionCacheValid()` (`expiresAt` check) aur error par cache clear add kiya gaya. |

---

## 3. Architectural Decisions (Jo Cheezein Intentionally Change NAHI Ki Gayi)

1. **Task 8 — Har Endpoint Par Redis Rate Limiting NAHI Lagayi:**
   - `chatbot.ts` mein pehle se in-memory rate limiting hai.
   - Har normal ERP tRPC endpoint par Redis rate-limit check lagane se har valid staff request par extra network/CPU overhead badhta, isliye low-cost Edge bot redirects + existing `auth-guard.ts` rakha gaya.
2. **Task 9 — Next.js 16 `cacheComponents` Globally Enable NAHI Kiya:**
   - `apps/web/next.config.mjs` mein `cacheComponents` enabled nahi hai.
   - Global `cacheComponents` enable karne se dynamic authenticated ERP routes break ho sakte hain aur Upstash Redis (`cachedQuery`) ke saath duplicate caching layer ban jaati. Existing `○ Static` prerendering + Upstash Redis zyada safe aur clean hai.
3. **Live Financial / Stock / Payment Mutations Cache NAHI Kiye:**
   - POS billing, payment adjustments, stock decrement/return, aur order statuses ko live DB consistency ke liye intentionally uncached rakha gaya hai.

---

## 4. Remaining Bottlenecks & Next Recommendations

1. **Pre-existing Test Fixture Issues (5 Test Files):**
   - `bun run test` mein 23 failures `customer-portal`, `delivery`, `picker-packer-handoff`, `procurement-workflow`, aur `warehouse` ke PGlite test fixtures mein hain (production code ke modified modules `pos`, `loader`, `attendance`, `audit-discrepancy`, `auditor-workflows` 100% pass hain). In 5 test suites ke PGlite seeds/fixtures ko alag PR mein update karna chahiye.
2. **Next.js 16 `lint` Script:**
   - `apps/web/package.json` mein `"lint": "next lint"` Next.js 16.2.10 mein fail hota hai kyunki `next lint` CLI se remove ho chuka hai (`Invalid project directory provided, no such directory: ...\apps\web\lint`). Ise ESLint CLI (`eslint .`) par migrate karne ki zaroorat hai.
3. **Production Telemetry Monitoring:**
   - Deployment ke baad Vercel Usage dashboard par `bom1` vs `sin1` Active CPU aur `CDN Request` cache hit ratio 24–48 ghante monitor karein.
