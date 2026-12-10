# ADVANCED CACHE & SECURITY ARCHITECTURE AUDIT — EVALUNA ERP

**तारीख:** 2026-12-10  
**Scope:** Upstash Redis (`redis-cache.ts`), `middlewareL1Cache`, Vercel Edge CDN (`route.ts`), React Query, `localStorage` (`provider.tsx`), Better Auth `cookieCache`, Service Worker (`next.config.mjs`).

---

## 1. Centralized Cache Dependency & Invalidation Map

| Cache Layer | Key / Scope | Owner / User Scope | Branch Scope | TTL | Invalidation Event | Sensitivity | Shared Cache Safe? |
|---|---|---|---|---|---|---|---|
| **Vercel Edge CDN (`route.ts`)** | `STATIC_CACHE_PROCEDURES` (`categories.list`, `branches.list`, `delivery.listRoutes`, `slabPricing.getByProductId`, `barcodes.listByProduct`) | Public / Shared | URL query | `s-maxage=300, swr=1800` | TTL expiry | Public / Reference | **YES** |
| **Vercel Edge CDN (`route.ts`)** | `CATALOG_CACHE_PROCEDURES` (`customer.browseProducts`, `discounts.listDailyOffers`) | Public / Shared | URL query | `s-maxage=30, swr=120` | TTL expiry | Public Catalog | **YES** |
| **Vercel Edge CDN (`images/[id]`)** | `/api/products/images/[id]` | Public | Global | `max-age=31536000, immutable` | Versioned URL / ID | Public Product Image | **YES** |
| **Browser `localStorage` (`provider.tsx`)** | `evaluna_rq_cache_v1` (strictly `PERSISTABLE_QUERY_PATHS` allowlist) | Same Browser | Cleared on Logout (`LogoutModal`) | 15 min | `LogoutModal` + 15m TTL | Public / Non-PII Reference Only | **YES (No PII stored)** |
| **Client Session RAM (`use-session.ts`)** | `cachedSessionData` | Single Browser Tab | Session cookie | 5 min (`expiresAt` checked) | `clearClientSessionCache()` in `LogoutModal` / fetch error | Authenticated User Session | **YES (Per-tab RAM)** |
| **Middleware L1 RAM (`middleware.ts`)** | `middlewareL1Cache` (`mwCacheKey` per token) | Per Session Token | Included in session payload | 5 min (`300_000ms`) | TTL expiry / `expiresAt` check / `clear` >500 entries | Auth Session | **YES (Per-lambda RAM)** |
| **Upstash Redis L2 (`redis-cache.ts`)** | `pos:catalog:<branchId>` | Shared across branch | `<branchId>` | 60s | `inventory.updateStockAndPrice`, `inventory.adjustStock`, `products.create/update/delete` | Branch Catalog & Stock | **YES (Branch-scoped)** |
| **Upstash Redis L2 (`redis-cache.ts`)** | `admin:dashboard_stats:<branchId>` | Admin/Manager | `<branchId>` | 60s | TTL expiry | Aggregate Metrics | **YES (Branch-scoped)** |
| **Upstash Redis L2 (`redis-cache.ts`)** | `notif:unread:<userId>:<branchId>` | `<userId>` | `<branchId>` | 30s | `notifications.markAsRead`, `markAllAsRead` | User-specific count | **YES (User+Branch scoped)** |
| **Upstash Redis L2 (`redis-cache.ts`)** | `reports:sales:<branch>:<start>:<end>`, `reports:gst:<branch>:<start>:<end>` | Protected roles | `<branch>` | 60s | TTL expiry | Analytical Reports | **YES (Branch+Date scoped)** |

---

## 2. Critical Security Checks Verified

1. **No Cross-Tenant CDN Cache Leakage:** `customers.list`, `staff.list`, `suppliers.list`, `warehouses.list`, and `vehicles.list` are **NOT** in `CATALOG_CACHE_PROCEDURES` — they never receive `Cache-Control: public`.
2. **No PII in `localStorage`:** `evaluna_rq_cache_v1` only stores public/non-PII catalog and reference queries (`PERSISTABLE_QUERY_PATHS`), and is explicitly removed in `LogoutModal`.
3. **Private Attachments Protected:** `/api/attendance/attachments/[id]` and `/api/finance/attachments/[id]` remain authenticated and are never cached publicly via Edge CDN.
4. **Live Transactional Consistency:** Live order creation, checkout stock deduction, ledger writes, and payment updates bypass shared Edge CDN and run inside atomic PostgreSQL transactions.
