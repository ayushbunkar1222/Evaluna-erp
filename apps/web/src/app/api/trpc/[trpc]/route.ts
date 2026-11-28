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

	// Edge-cache public catalog, categories, slab-pricing, and static reference data on Vercel CDN
	// This reduces Vercel Serverless Function invocations and Neon DB reads by over 95%
	if (
		res.status === 200 &&
		(url.includes("pos.catalog") ||
			url.includes("customer.browseProducts") ||
			url.includes("categories.list") ||
			url.includes("branches.list") ||
			url.includes("delivery.listRoutes") ||
			url.includes("discounts.listDailyOffers") ||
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

	return res;
}

export async function POST(req: Request) {
	return handler(req);
}
