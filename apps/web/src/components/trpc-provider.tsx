"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createTRPCClient, httpBatchLink } from "@trpc/client";
import { useEffect, useState } from "react";
import superjson from "superjson";
import { registerOfflineSync } from "@/lib/offline/sync";
import { offlineSyncLink } from "@/lib/offline/trpc-link";
import { trpc } from "@/lib/trpc/client";
import type { AppRouter } from "@/lib/trpc/router";

export function TRPCReactProvider({ children }: { children: React.ReactNode }) {
	useEffect(() => {
		registerOfflineSync();
	}, []);

	const [queryClient] = useState(
		() =>
			new QueryClient({
				defaultOptions: {
					queries: {
						staleTime: 5 * 60 * 1000, // 5 minutes stale time (preserves offline data snapshots)
						gcTime: 24 * 60 * 60 * 1000, // 24 hours garbage collection time (offline friendly)
						refetchOnWindowFocus: false,
						refetchOnMount: false,
						refetchOnReconnect: false,
						refetchIntervalInBackground: false,
						networkMode: "offlineFirst", // Offline-first network mode for Vercel PWA
						retry: false,
					},
					mutations: {
						networkMode: "offlineFirst",
					},
				},
			}),
	);
	const [trpcClient] = useState(() =>
		createTRPCClient<AppRouter>({
			links: [
				offlineSyncLink,
				httpBatchLink({
					url: `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/trpc`,
					transformer: superjson,
					maxURLLength: 2048,
					maxItems: 10,
				}),
			],
		}),
	);

	return (
		<QueryClientProvider client={queryClient}>
			<trpc.Provider client={trpcClient} queryClient={queryClient}>
				{children}
			</trpc.Provider>
		</QueryClientProvider>
	);
}
