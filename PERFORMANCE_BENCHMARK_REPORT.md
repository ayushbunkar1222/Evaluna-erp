# PERFORMANCE BENCHMARK REPORT — EVALUNA ERP

Is report mein **Measured Results** (jo tools, `EXPLAIN`, aur Vercel telemetry screenshots se direct dekhe gaye) aur **Expected Improvements** ko alag-alag clearly dikhaya gaya hai. Koi bhi metric fabricate nahi kiya gaya hai.

---

## 1. Measured Telemetry (Vercel Fluid Active CPU Screenshots)

User ke Vercel Usage dashboard screenshots se observed numbers:

| Metric | Observed Value | Source |
|---|---|---|
| **30-Day Fluid Active CPU Total** | `2h 14s / 4h` | Vercel Usage UI |
| **Previous Peak Day (Nov 28)** | `~23m / day` | Vercel Usage Graph |
| **Dec 9 Daily Total** | `6m 43s / day` (`bom1`: `4m 33s` [67.6%], `sin1`: `2m 10s` [32.3%]) | Vercel Regions Graph (Dec 9, 2026) |
| **Other Regions (`sfo1`, `lhr1`, `fra1`, `gru1`)** | `0s` (`0.0%`) on Dec 9 | Vercel Regions Graph (Dec 9, 2026) |
| **Runtime Split (30-Day)** | `nodejs26.x`: `2h 14s` (`function`: `1h 11m` [59.7%], `middleware`: `48m 28s` [40.3%]) | Vercel Runtime & Type Graphs |

### Mumbai (`bom1`) vs Singapore (`sin1`) Analysis
- Dec 9 ko `bom1` (`4m 33s`, 67.6%) aur `sin1` (`2m 10s`, 32.3%) par saara compute concentrate hua, jabki US/EU regions (`sfo1`, `lhr1`, `fra1`, `gru1`) `0s` par aa gaye.
- **Important Technical Distinction:** Region change karne se direct Active CPU kam nahi hota; region DB latency aur cross-region wait time affect karta hai. Active CPU reduction API caching, middleware L1 cache, duplicate query removal, aur static pages se aata hai.

---

## 2. Database Query Plan Verification (Measured via `EXPLAIN`)

Read-only `EXPLAIN` runs ne confirm kiya ki core tables par B-Tree indexes active hain aur `Seq Scan` nahi ho raha:

1. **Orders Query (`EXPLAIN_ORDERS`):**
   ```text
   Limit (cost=0.27..2.81 rows=50 width=31)
   -> Index Scan Backward using idx_orders_created_at on orders (cost=0.27..23.03 rows=449 width=31)
      Filter: (branch_id = 1)
   ```
2. **Notifications Query (`EXPLAIN_NOTIF`):**
   ```text
   Limit (cost=0.15..32.92 rows=46 width=4)
   -> Index Scan using idx_notifications_branch_id on notifications (cost=0.15..32.92 rows=46 width=4)
      Index Cond: (branch_id = 1)
      Filter: (NOT is_read)
   ```

---

## 3. Code Quality & Automated Checks

| Check | Command | Result | Details |
|---|---|---|---|
| **TypeScript Check** | `bun run check-types` | **PASS** (`exit code 0`) | 4/4 Turbo tasks successful |
| **Unit / Router Tests** | `cd apps/web && bun run test` | **350 pass, 23 fail** | 37 files, 1449 `expect()` calls. Modified modules (`pos.test.ts`, `loader.test.ts`, `attendance.test.ts`, `audit-discrepancy.test.ts`, `auditor-workflows.test.ts`) 100% PASS. 23 failures PGlite fixture mismatches in `customer-portal`, `delivery`, `picker-packer-handoff`, `procurement-workflow`, `warehouse`. |
| **ESLint** | `cd apps/web && bun run lint` | **FAIL (CLI config)** | `Invalid project directory provided, no such directory: ...\apps\web\lint` (Next.js 16.2.10 removed `next lint`) |
| **Production Build** | `cd apps/web && bun run build` | **PASS** (`exit code 0`) | Final production build (`Next.js 16.2.10 Turbopack`) latest edits (`reports.ts`, `products/images/[id]/route.ts`) ke baad clean pass hua. |

---

## 4. Expected Improvements (Post-Deploy — Telemetry Required)

Ye improvements code changes par based **expected** gains hain (exact percentage production deploy ke baad Vercel Observability mein measure hoga):

1. **`notifications.unreadCount` (30s Redis cache + `ctx.user.staff?.id` reuse):**
   - Expected: Har unread poll/navigation par `staff` table ki extra query khatam hogi aur repeat DB calls 30s window mein eliminate hongi.
2. **`orders.getDashboardSummary` (`Promise.all` parallelization):**
   - Expected: `staffTargetPromise` parallel hone se dashboard summary ki tail latency kam hogi.
3. **`reports.getSalesReport` & `reports.getGstReport` (60s Redis cache + `.limit(1000)`):**
   - Expected: Repeated report opens par DB aggregation CPU aur function duration drastically ghatenge; `.limit(1000)` unbounded memory/JSON spikes rokega.
4. **`/api/products/images/[id]` (5-column select + Vercel CDN `immutable` headers):**
   - Expected: DB/disk fallback images Vercel Edge CDN par cache hongi, jisse repeat image requests par 0 Node.js function CPU lagega.
5. **Security Hardening (`route.ts`, `provider.tsx`, `logout-modal.tsx`, `use-session.ts`, `vercel.json`):**
   - Expected: Zero PII leakage across CDN/localStorage + clean logout cache isolation, bina public catalog caching khoye.
