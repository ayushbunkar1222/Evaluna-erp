"use client";

import {
	dehydrate,
	hydrate,
	QueryClient,
	QueryClientProvider,
} from "@tanstack/react-query";
import { httpBatchLink } from "@trpc/client";
import React, { useState } from "react";
import superjson from "superjson";
import { registerOfflineSync } from "@/lib/offline/sync";
import { offlineSyncLink } from "@/lib/offline/trpc-link";
import { trpc } from "@/lib/trpc/client";

const RQ_PERSIST_KEY = "evaluna_rq_cache_v1";
const RQ_PERSIST_MAX_AGE_MS = 15 * 60 * 1000; // 15 minutes
// Strictly persist ONLY non-sensitive public/reference catalog queries (never PII, orders, carts, staff, or customers)
const PERSISTABLE_QUERY_PATHS = new Set([
	"categories.list",
	"branches.list",
	"delivery.listRoutes",
	"customer.browseProducts",
	"discounts.listDailyOffers",
	"slabPricing.getByProductId",
	"barcodes.listByProduct",
]);

function isPersistableQueryKey(queryKey: readonly unknown[]): boolean {
	if (!Array.isArray(queryKey) || queryKey.length === 0) return false;
	const first = queryKey[0];
	if (Array.isArray(first)) {
		const joined = first.filter((x) => typeof x === "string").join(".");
		return PERSISTABLE_QUERY_PATHS.has(joined);
	}
	if (typeof first === "string") {
		return PERSISTABLE_QUERY_PATHS.has(first);
	}
	return false;
}

export default function TRPCProvider({
	children,
}: {
	children: React.ReactNode;
}) {
	React.useEffect(() => {
		registerOfflineSync();
	}, []);

	const [queryClient] = useState(
		() =>
			new QueryClient({
				defaultOptions: {
					queries: {
						staleTime: 5 * 60 * 1000, // 5 minutes cache
						gcTime: 30 * 60 * 1000, // 30 minutes in memory
						refetchOnWindowFocus: false,
						refetchOnMount: false,
						refetchOnReconnect: false,
						refetchIntervalInBackground: false,
						retry: false,
						networkMode: "offlineFirst",
					},
					mutations: {
						networkMode: "offlineFirst",
					},
				},
			}),
	);

	// Hydrate static/catalog queries from localStorage on mount & persist updates (0ms reload, 0 Vercel calls)
	React.useEffect(() => {
		if (typeof window === "undefined") return;
		try {
			const raw = window.localStorage.getItem(RQ_PERSIST_KEY);
			if (raw) {
				const parsed = superjson.parse<{ timestamp: number; state: any }>(raw);
				if (
					parsed &&
					typeof parsed.timestamp === "number" &&
					Date.now() - parsed.timestamp < RQ_PERSIST_MAX_AGE_MS &&
					parsed.state
				) {
					hydrate(queryClient, parsed.state);
				} else {
					window.localStorage.removeItem(RQ_PERSIST_KEY);
				}
			}
		} catch {
			// Ignore malformed cache
		}

		let saveTimer: ReturnType<typeof setTimeout> | null = null;
		const unsubscribe = queryClient.getQueryCache().subscribe(() => {
			if (saveTimer) clearTimeout(saveTimer);
			saveTimer = setTimeout(() => {
				try {
					const dehydrated = dehydrate(queryClient, {
						shouldDehydrateQuery: (query) =>
							query.state.status === "success" &&
							isPersistableQueryKey(query.queryKey),
					});
					if (dehydrated.queries.length > 0) {
						const serialized = superjson.stringify({
							timestamp: Date.now(),
							state: dehydrated,
						});
						// Guard against exceeding localStorage quota (~2MB limit)
						if (serialized.length < 2 * 1024 * 1024) {
							window.localStorage.setItem(RQ_PERSIST_KEY, serialized);
						}
					}
				} catch {
					// Ignore storage quota errors
				}
			}, 1500);
		});

		return () => {
			if (saveTimer) clearTimeout(saveTimer);
			unsubscribe();
		};
	}, [queryClient]);
	const [trpcClient] = useState(() =>
		trpc.createClient({
			links: [
				offlineSyncLink,
				httpBatchLink({
					url: `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/trpc`,
					transformer: superjson,
					maxURLLength: 2048,
					maxItems: 10,
					fetch(url, options) {
						return fetch(url, {
							...options,
							credentials: "include",
						});
					},
				}),
			],
		}),
	);
	return (
		<trpc.Provider client={trpcClient} queryClient={queryClient}>
			<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
		</trpc.Provider>
	);
}
