# EVALUNA ARCHITECTURE COMPUTE ELIMINATION (PHASE 13)

**Goal:** Unnecessary Vercel Function executions ko architecture level par eliminate karna, bina security, stock accuracy, ya transactional consistency compromise kiye.

---

## 1. Existing vs Proposed Architecture

Evaluna ERP pehle se ek strong **Static-First UI Shell + Authenticated API** architecture par chal raha hai:
- Next.js `next build` ke mutabik lagbhag saare pages (`/`, `/products`, `/login`, `/about`, `/pricing`, `/pos`, `/manager/*`, `/sales/*`, `/picker/*`, `/packer/*`, `/loader/*`, `/putter/*`, `/hr/*`, `/finance/*`, `/warehouse/*`) **`○ (Static)`** prerender hote hain.
- Sirf dynamic parameter routes (`/sales/orders/[id]`, `/loader/loading/[tripId]`, `/procurement/incoming/[id]`, `/profile`, etc.) aur `/api/*` **`ƒ (Dynamic)`** hain.
- **Phase 13 Mein Kya Add Kiya Gaya:**
  1. `apps/web/src/app/api/openapi.json/route.ts`: `export const dynamic = "force-static"` + `Cache-Control: public, max-age=3600, s-maxage=86400` add karke `/api/openapi.json` ko zero-Function CDN static route banaya gaya.
  2. `apps/web/src/app/api/products/images/[id]/route.ts`: `ETag` (`"img-${row.id}-${data.length}"`) aur `If-None-Match` -> `304 Not Modified` add kiya gaya.
  3. `apps/web/src/app/api/attendance/attachments/[id]/route.ts`: `SELECT *` ki jagah explicit 5-column projection lagayi gayi.

---

## 2. Function Execution Elimination Map (Category A–F)

| Category | Description | Evaluna ERP Routes / Procedures | Why & Security Boundary |
|---|---|---|---|
| **CATEGORY A: Zero-Function Static / CDN** | Build-time static HTML/JSON, 0 Vercel Function execution | `/`, `/products`, `/login`, `/about`, `/pricing`, `/privacy`, `/terms`, `/robots.txt`, `/sitemap.xml`, `/api/openapi.json`, dashboard HTML shells (`○ Static`), `/_next/static/*`, `/fonts/*` | Koi user-specific PII nahi; `ClientIntlProvider` se language client-side switch hoti hai. |
| **CATEGORY B: Shared Safe Cache (No Function on Hit)** | Edge CDN cache (`s-maxage` + `stale-while-revalidate`) | `GET /api/trpc/categories.list`, `branches.list`, `delivery.listRoutes`, `slabPricing.getByProductId`, `barcodes.listByProduct`, `customer.browseProducts`, `discounts.listDailyOffers`, `GET /api/products/images/[id]` | Strictly non-PII public/reference catalog data. Private customer/staff/warehouse lists intentionally excluded. |
| **CATEGORY C: Authenticated + Cached Read Models** | Auth check ke baad Redis / precomputed summary table | `admin.getDashboardStats` (60s Redis), `reports.getDailyBranchMetrics` (`daily_branch_metrics`), `reports.getSalesReport` (60s Redis), `reports.getGstReport` (60s Redis), `notifications.unreadCount` (30s user-scoped Redis) | Auth + branch/user isolation server par verified rehta hai. |
| **CATEGORY D: Authenticated Live DB Reads** | Live operational/financial accuracy required | `pos.catalog`, `orders.list`, `customers.list`, `staff.list`, `finance/*`, `attendance/attachments/[id]`, `finance/attachments/[id]`, `health` | Live stock, balances, ya private attachments kabhi publicly cache nahi hote. |
| **CATEGORY E: Transactional Function Execution** | ACID PostgreSQL transactions + Idempotency | `pos.createOrder`, `pos.holdBill`, `orders.create`, `customer.placeOrder` (`pendingSync`), `payments.*`, `inventory.*`, `loader.*`, `audit.reconcile` | `uniq_orders_idempotency_key` aur `pendingSync` UUID duplicate transactions rokte hain. |
| **CATEGORY F: Background / Scheduled Worker Candidates** | Heavy async / scheduled workloads | `/api/cron/cleanup` (daily `0 3 * * *` pruning + `refreshDailyBranchMetrics(2)`), bulk email/WhatsApp queue (`notificationQueue` in `notification-service.ts`), future large PDF/Excel batch exports | Paid external worker (BullMQ/Inngest/Trigger.dev) abhi zaroori nahi kyunki PDF client-side/dynamic import se chalta hai aur notification queue bounded retries (1m/5m/15m) par hai. |

---

## 3. CDN Cache-Hit & Idempotency Audit

### CDN Cache-Hit Verification
- **Public Reference (`STATIC_CACHE_PROCEDURES`):** `Cache-Control: public, max-age=60, s-maxage=300, stale-while-revalidate=1800` + `Vercel-CDN-Cache-Control`.
- **Public Catalog (`CATALOG_CACHE_PROCEDURES`):** `Cache-Control: public, max-age=0, s-maxage=30, stale-while-revalidate=120`.
- **Product Images (`/api/products/images/[id]`):** External Cloudinary/S3 URLs -> `301` + `immutable`; DB/disk fallback -> `200`/`304` + `ETag` + `immutable`.
- **Private Data Guarantee:** `customers.list`, `staff.list`, `suppliers.list`, `vehicles.list`, `warehouses.list`, `finance/attachments/[id]`, aur `attendance/attachments/[id]` par public CDN caching **disabled** hai.
- **Note:** Real `x-vercel-cache: HIT/MISS` headers production deploy ke baad `curl -I` ya Vercel Observability se verify karne honge.

### Idempotency Findings (Already Implemented & Verified)
- `packages/db/src/schema.ts`: `uniq_orders_idempotency_key` partial unique index (`WHERE idempotency_key IS NOT NULL`) + `pendingSync` UUID primary key.
- `customer.ts`, `orders.ts`, `pos.ts`, `inventory-service.ts`, `putaway-service.ts`, `audit.ts`, `loader.ts`, `van-stock.ts`: duplicate checkout/deduction/reconciliation guards active hain.

---

## 4. Compute Accounting & Measured vs Expected Savings

### Measured Vercel Telemetry (Screenshots)
- **Peak Day (Nov 28):** `~23m / day` Fluid Active CPU.
- **Dec 9:** `6m 43s / day` (`bom1`: `4m 33s` [67.6%], `sin1`: `2m 10s` [32.3%], `sfo1/lhr1/fra1/gru1`: `0s` [0.0%]).
- **30-Day Cumulative:** `2h 14s / 4h` (`function`: `1h 11m` [59.7%], `middleware`: `48m 28s` [40.3%]).

### Infrastructure Cost Separation (Phase 13)
- **Vercel Active CPU & Invocations Avoided:** `/api/openapi.json` ab static CDN se serve hoga (0 Function invocations). `ETag`/`304` image body serialization bachata hai (Function sirf CDN miss par chalta hai).
- **Neon DB Compute Saved:** `attendance/attachments/[id]` aur `finance/attachments/[id]` par explicit column projection + `pos.ts` bulk insert.
- **Extra Paid Infrastructure Cost:** `\$0` (koi naya paid worker ya queue service add nahi ki gayi).

---

## 5. Remaining Bottlenecks & Deployment Requirements

1. **Pre-deploy Local Checks:** `bun run check-types` PASS; `cd apps/web && bun run build` verified.
2. **Post-deploy Verification Required:** Deploy ke baad Vercel Usage dashboard par `bom1` + `sin1` Active CPU aur `CDN Requests` cache hit rate 24–48h monitor karein.
3. **Unrelated Existing Items:** `apps/web/package.json` ki `"lint": "next lint"` script ko ESLint CLI par update karna aur 5 test suites ke 23 PGlite fixture mismatches fix karna baaki hai.
