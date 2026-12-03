import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { createTRPCContext } from "@/lib/trpc/init";
import { appRouter } from "@/lib/trpc/router";

const handler = (req: Request) =>
	fetchRequestHandler({
		endpoint: "/api/trpc",
		req,
		router: appRouter,
		createContext: ({ req }) => createTRPCContext({ req }),
	});

const STATIC_CACHE_PROCEDURES = new Set([
	"categories.list",
	"branches.list",
	"delivery.listRoutes",
	"slabPricing.getByProductId",
	"barcodes.listByProduct",
]);

const CATALOG_CACHE_PROCEDURES = new Set([
	"pos.catalog",
	"customer.browseProducts",
	"discounts.listDailyOffers",
	"customers.list",
	"warehouses.list",
	"suppliers.list",
	"vehicles.list",
	"staff.list",
]);

export async function GET(req: Request) {
	const res = await handler(req);

	if (res.status !== 200) {
		return res;
	}

	// Extract batched procedure names from /api/trpc/proc1,proc2
	const pathname = new URL(req.url).pathname;
	const procSegment = pathname.replace(/^\/api\/trpc\/?/, "");
	const procedures = procSegment ? procSegment.split(",").filter(Boolean) : [];

	if (procedures.length === 0) {
		return res;
	}

	const allStatic = procedures.every((p) => STATIC_CACHE_PROCEDURES.has(p));
	const allCatalogOrStatic = procedures.every(
		(p) => CATALOG_CACHE_PROCEDURES.has(p) || STATIC_CACHE_PROCEDURES.has(p),
	);

	// Edge-cache static/slow-changing reference data aggressively (5 min + 30 min SWR)
	if (allStatic) {
		res.headers.set(
			"Cache-Control",
			"public, max-age=60, s-maxage=300, stale-while-revalidate=1800",
		);
		res.headers.set(
			"CDN-Cache-Control",
			"public, s-maxage=300, stale-while-revalidate=1800",
		);
		res.headers.set(
			"Vercel-CDN-Cache-Control",
			"public, s-maxage=300, stale-while-revalidate=1800",
		);
	} else if (allCatalogOrStatic) {
		// Edge-cache product catalog on Vercel CDN to eliminate 90%+ DB & compute hits
		const hasPosCatalog = procedures.includes("pos.catalog");
		const sMaxAge = hasPosCatalog ? 15 : 30;
		const swr = hasPosCatalog ? 60 : 120;
		res.headers.set(
			"Cache-Control",
			`public, max-age=0, s-maxage=${sMaxAge}, stale-while-revalidate=${swr}`,
		);
		res.headers.set(
			"CDN-Cache-Control",
			`public, s-maxage=${sMaxAge}, stale-while-revalidate=${swr}`,
		);
		res.headers.set(
			"Vercel-CDN-Cache-Control",
			`public, s-maxage=${sMaxAge}, stale-while-revalidate=${swr}`,
		);
	}

	return res;
}

export async function POST(req: Request) {
	return handler(req);
}
