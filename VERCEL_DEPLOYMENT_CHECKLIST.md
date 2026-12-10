# VERCEL PRODUCTION DEPLOYMENT & MONITORING CHECKLIST — EVALUNA ERP

## 1. Pre-Deployment Verification (Local)
- [ ] Run `bun run check-types` from repo root — must exit with `0`.
- [ ] Run `cd apps/web && bun run build` — must exit with `0` and show `○ (Static)` for `/`, `/login`, `/products`, `/pricing`, `/privacy`, `/terms`, and dashboard shells.
- [ ] Verify `apps/web/vercel.json` is valid JSON (`"regions": ["sin1"]`, bot `redirects`, daily `crons`).

## 2. Vercel Environment Variables Check (Both Vercel Projects)
Ensure these are set in **Vercel Dashboard → Settings → Environment Variables** (Production):
- [ ] `DATABASE_URL` (Neon Postgres Singapore URL — `lib/db/index.ts` auto-upgrades to `-pooler`)
- [ ] `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN` (critical for shared L2 cache in `middleware.ts`, `pos.catalog`, `admin.getDashboardStats`, `notifications.unreadCount`)
- [ ] `CRON_SECRET` (secures `/api/cron/cleanup`)

## 3. Deploy to Production
1. Commit and push the remaining local optimizations (`middleware.ts`, `notifications.ts`, `orders.ts`, and the 4 audit `.md` reports) to GitHub `main`.
2. Wait 2–3 minutes for **both** Vercel projects to finish building (`Ready`).

## 4. Post-Deployment Smoke Test (Critical ERP Workflows)
- [ ] Open `/` and `/login` in Incognito — verify instant load (`x-vercel-cache: HIT`) and check login works.
- [ ] **Sales POS (`/sales/pos`):** Verify catalog loads, search/filter works, and billing checkout completes.
- [ ] **Warehouse → Sales Sync:** Update stock/price in Warehouse, open `/sales/pos`, verify updated qty/price appears.
- [ ] **Notifications Bell:** Verify unread badge loads and `Mark as Read` updates the count.
- [ ] **Driver (`/driver/delivery`) & Loader (`/loader/loading`, `/loader/history`):** Verify active stops, loading queue, and history load properly.

## 5. How to Monitor Active CPU in Vercel (After 24–48 Hours)
1. Open **Vercel Dashboard → Usage → Fluid Active CPU**.
2. Filter to **Past 24 Hours** (do not look at 30-day cumulative totals when checking new deploys).
3. Check **Regions** tab:
   - `sfo1`, `iad1`, `fra1`, `lhr1`, `gru1` should remain near `0s`.
   - `bom1` (`middleware`) should drop significantly below the previous `4m 33s/day`.
   - `sin1` (`function`) should stay low (~`1.5m–2.5m/day`).
4. Check **Firewall → Bot Management** to confirm `http_library` and `unknown_crawler` hits are redirected at Edge before reaching compute.
