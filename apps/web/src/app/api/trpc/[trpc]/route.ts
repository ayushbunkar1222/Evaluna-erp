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

export async function GET(req: Request) {
	const res = await handler(req);
	const url = req.url;

	// Edge-cache static/slow-changing reference data aggressively (5 min)
	if (
		res.status === 200 &&
		(url.includes("categories.list") ||
			url.includes("branches.list") ||
			url.includes("delivery.listRoutes") ||
			url.includes("slabPricing.getByProductId") ||
			url.includes("barcodes.listByProduct"))
	) {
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
	}

	// Edge-cache product catalog with a very short TTL so new items appear within seconds
	// (10s CDN cache + 30s stale-while-revalidate = background refresh, never stale > 40s)
	if (
		res.status === 200 &&
		(url.includes("pos.catalog") ||
			url.includes("customer.browseProducts") ||
			url.includes("discounts.listDailyOffers"))
	) {
		res.headers.set(
			"Cache-Control",
			"public, max-age=0, s-maxage=10, stale-while-revalidate=30",
		);
		res.headers.set(
			"CDN-Cache-Control",
			"public, s-maxage=10, stale-while-revalidate=30",
		);
		res.headers.set(
			"Vercel-CDN-Cache-Control",
			"public, s-maxage=10, stale-while-revalidate=30",
		);
	}

	return res;
}

export async function POST(req: Request) {
	return handler(req);
}
