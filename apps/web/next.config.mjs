import withPWAInit from "@ducanh2912/next-pwa";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const withPWA = withPWAInit({
	dest: "public",
	disable: process.env.NODE_ENV === "development",
	fallbacks: {
		document: "/offline.html",
	},
	cacheOnFrontEndNav: true,
	aggressiveFrontEndNavCaching: true,
	reloadOnOnline: true,
	workboxOptions: {
		navigateFallback: "/offline.html",
		navigateFallbackDenylist: [/^\/api\//],
		exclude: [/\/api\/(?!products\/images\/)/],
		runtimeCaching: [
			{
				// Cache fonts with a long TTL - fonts never change
				urlPattern: /\/fonts\//i,
				handler: "CacheFirst",
				options: {
					cacheName: "fonts-cache",
					expiration: {
						maxEntries: 30,
						maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
					},
				},
			},
			{
				// Cache Cloudinary CDN images directly in browser CacheStorage for 30 days (0 Vercel/Neon compute)
				urlPattern: /^https:\/\/res\.cloudinary\.com\//i,
				handler: "CacheFirst",
				options: {
					cacheName: "cloudinary-images-cache",
					expiration: {
						maxEntries: 500,
						maxAgeSeconds: 60 * 60 * 24 * 30, // 30 days
					},
				},
			},
			{
				// Cache product catalog images in client disk CacheStorage for 30 days
				// Prevents re-downloading images and saves 100% bandwidth & DB read units on repeat loads
				urlPattern: /\/api\/products\/images\//i,
				handler: "StaleWhileRevalidate",
				options: {
					cacheName: "product-images-cache",
					expiration: {
						maxEntries: 500,
						maxAgeSeconds: 60 * 60 * 24 * 30, // 30 days
					},
				},
			},
			{
				// Cache static images
				urlPattern: /\.(?:png|jpg|jpeg|svg|gif|webp|ico)$/i,
				handler: "StaleWhileRevalidate",
				options: {
					cacheName: "static-images",
					expiration: {
						maxEntries: 150,
						maxAgeSeconds: 60 * 60 * 24 * 30, // 30 days
					},
				},
			},
			{
				// Cache Next.js App Router RSC data payloads and JS chunks
				urlPattern: /\/_next\/data\/|.*[?&]_rsc=|\/_next\/static\//i,
				handler: "StaleWhileRevalidate",
				options: {
					cacheName: "rsc-static-chunks",
					expiration: {
						maxEntries: 300,
						maxAgeSeconds: 60 * 60 * 24 * 30, // 30 days
					},
				},
			},
			{
				// Cache pages with StaleWhileRevalidate to guarantee offline availability
				urlPattern: /^(?!.*\/api\/).*/i,
				handler: "StaleWhileRevalidate",
				options: {
					cacheName: "offlineCache",
					expiration: {
						maxEntries: 300,
						maxAgeSeconds: 60 * 60 * 24 * 30, // 30 days
					},
				},
			},
		],
	},
});

/** @type {import('next').NextConfig} */
const nextConfig = {
	poweredByHeader: false,
	compress: true,
	basePath: process.env.BASE_PATH || "",
	env: {
		NEXT_PUBLIC_BASE_PATH: process.env.BASE_PATH || "",
	},
	images: {
		remotePatterns: [
			{ protocol: "https", hostname: "**" },
			{ protocol: "http", hostname: "**" },
		],
		unoptimized: true,
	},
	serverExternalPackages: ["@electric-sql/pglite", "postgres", "bcryptjs"],
	experimental: {
		optimizePackageImports: [
			"lucide-react",
			"@evaluna/ui",
			"framer-motion",
			"@react-pdf/renderer",
			"date-fns",
			"@tanstack/react-query",
			"@trpc/client",
			"@trpc/react-query",
			"recharts",
		],
	},
	compiler: {
		// Remove console.log in production for better performance
		removeConsole:
			process.env.NODE_ENV === "production"
				? { exclude: ["error", "warn"] }
				: false,
	},
	typescript: {
		ignoreBuildErrors: true,
	},
	async rewrites() {
		const staffUrl = process.env.STAFF_APP_URL?.replace(/\/$/, "");
		if (!staffUrl) return [];

		return [
			// Forward all staff dashboard sections to Vercel 2 (Staff App)
			{
				source: "/admin/:path*",
				destination: `${staffUrl}/admin/:path*`,
			},
			{
				source: "/warehouse/:path*",
				destination: `${staffUrl}/warehouse/:path*`,
			},
			{
				source: "/picker/:path*",
				destination: `${staffUrl}/picker/:path*`,
			},
			{
				source: "/packer/:path*",
				destination: `${staffUrl}/packer/:path*`,
			},
			{
				source: "/loader/:path*",
				destination: `${staffUrl}/loader/:path*`,
			},
			{
				source: "/delivery/:path*",
				destination: `${staffUrl}/delivery/:path*`,
			},
			{
				source: "/finance/:path*",
				destination: `${staffUrl}/finance/:path*`,
			},
			{
				source: "/hr/:path*",
				destination: `${staffUrl}/hr/:path*`,
			},
			{
				source: "/payroll/:path*",
				destination: `${staffUrl}/payroll/:path*`,
			},
			{
				source: "/auditor/:path*",
				destination: `${staffUrl}/auditor/:path*`,
			},
			{
				source: "/manager/:path*",
				destination: `${staffUrl}/manager/:path*`,
			},
			{
				source: "/superadmin/:path*",
				destination: `${staffUrl}/superadmin/:path*`,
			},
		];
	},
	async headers() {
		return [
			{
				// Cache public storefront page shells on Vercel Edge CDN (5 min TTL)
				source: "/",
				headers: [
					{
						key: "Cache-Control",
						value: "public, max-age=60, s-maxage=300, stale-while-revalidate=86400",
					},
					{
						key: "Vercel-CDN-Cache-Control",
						value: "public, s-maxage=300, stale-while-revalidate=86400",
					},
				],
			},
			{
				source: "/products",
				headers: [
					{
						key: "Cache-Control",
						value: "public, max-age=60, s-maxage=300, stale-while-revalidate=86400",
					},
					{
						key: "Vercel-CDN-Cache-Control",
						value: "public, s-maxage=300, stale-while-revalidate=86400",
					},
				],
			},
			{
				// Cache product images on Vercel Edge CDN for 1 year (immutable)
				source: "/api/products/images/:path*",
				headers: [
					{
						key: "Cache-Control",
						value: "public, max-age=31536000, immutable",
					},
					{
						key: "CDN-Cache-Control",
						value: "public, max-age=31536000, immutable",
					},
					{
						key: "Vercel-CDN-Cache-Control",
						value: "public, max-age=31536000, immutable",
					},
				],
			},
			{
				// Cache static assets (logos, images, icons, manifest) on Vercel CDN & Cloudflare Edge
				source: "/:file((?:logo|favicon|icon|manifest).*\\.(?:png|jpg|jpeg|svg|ico|json|webp))",
				headers: [
					{
						key: "Cache-Control",
						value: "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400",
					},
					{
						key: "CDN-Cache-Control",
						value: "public, s-maxage=604800, stale-while-revalidate=86400",
					},
					{
						key: "Cloudflare-CDN-Cache-Control",
						value: "public, s-maxage=604800, stale-while-revalidate=86400",
					},
					{
						key: "Vercel-CDN-Cache-Control",
						value: "public, s-maxage=604800, stale-while-revalidate=86400",
					},
				],
			},
			{
				// Next.js static media bundles and chunks (Cloudflare & Vercel edge caching)
				source: "/_next/static/:path*",
				headers: [
					{
						key: "CDN-Cache-Control",
						value: "public, max-age=31536000, immutable",
					},
					{
						key: "Cloudflare-CDN-Cache-Control",
						value: "public, max-age=31536000, immutable",
					},
				],
			},
			{
				// Cache our custom fonts for 1 year (immutable)
				source: "/fonts/(.*)",
				headers: [
					{
						key: "Cache-Control",
						value: "public, max-age=31536000, immutable",
					},
					{
						key: "CDN-Cache-Control",
						value: "public, max-age=31536000, immutable",
					},
					{
						key: "Cloudflare-CDN-Cache-Control",
						value: "public, max-age=31536000, immutable",
					},
				],
			},
			{
				source: "/(.*)",
				headers: [
					{
						key: "X-Frame-Options",
						value: "DENY",
					},
					{
						key: "X-Content-Type-Options",
						value: "nosniff",
					},
					{
						key: "Referrer-Policy",
						value: "strict-origin-when-cross-origin",
					},
					{
						key: "Strict-Transport-Security",
						value: "max-age=31536000; includeSubDomains; preload",
					},
				],
			},
		];
	},
};

export default withPWA(withNextIntl(nextConfig));
