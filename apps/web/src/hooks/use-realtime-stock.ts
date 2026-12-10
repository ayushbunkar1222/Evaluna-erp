"use client";

import { useEffect, useRef } from "react";
import { useTRPC } from "@/lib/trpc/client";

const MIN_VISIBILITY_REFRESH_MS = 45_000; // 45s cooldown between tab-focus refreshes
const ACTIVE_REFRESH_MS = 60_000; // 60s when tab is visible and user is active
const MAX_BACKOFF_MS = 240_000; // 4m cap when user is idle on an open tab
const IDLE_CUTOFF_MS = 5 * 60_000; // Pause completely after 5m of zero user interaction

/**
 * Visibility-aware Smart Stock Refresh hook.
 * Replaces persistent SSE (/api/customer/stock-events) to eliminate idle Vercel serverless CPU,
 * while keeping stock fresh when the customer actively browses or returns to a background tab.
 */
export function useRealtimeStock() {
	const trpc = useTRPC();
	const utils = trpc.useUtils();
	const lastRefreshRef = useRef<number>(Date.now());
	const lastInteractionRef = useRef<number>(Date.now());
	const intervalMsRef = useRef<number>(ACTIVE_REFRESH_MS);

	useEffect(() => {
		if (typeof window === "undefined" || typeof document === "undefined") return;

		let timerId: ReturnType<typeof setTimeout> | null = null;
		let isMounted = true;

		const refreshStock = () => {
			if (!isMounted || document.visibilityState === "hidden") return;
			const now = Date.now();
			if (now - lastRefreshRef.current < MIN_VISIBILITY_REFRESH_MS) return;
			lastRefreshRef.current = now;
			utils.customer.browseProducts.invalidate();
			utils.customer.getCart.invalidate();
		};

		const scheduleNext = () => {
			if (timerId) clearTimeout(timerId);
			if (!isMounted || document.visibilityState === "hidden") return;

			const idleFor = Date.now() - lastInteractionRef.current;
			if (idleFor >= IDLE_CUTOFF_MS) {
				// User is idle (>5m): pause polling completely until next interaction or tab switch
				return;
			}

			timerId = setTimeout(() => {
				refreshStock();
				// Adaptive exponential backoff if no recent interaction
				const sinceInteraction = Date.now() - lastInteractionRef.current;
				intervalMsRef.current =
					sinceInteraction > 90_000
						? Math.min(MAX_BACKOFF_MS, intervalMsRef.current * 2)
						: ACTIVE_REFRESH_MS;
				scheduleNext();
			}, intervalMsRef.current);
		};

		const onInteraction = () => {
			const wasIdle = Date.now() - lastInteractionRef.current >= IDLE_CUTOFF_MS;
			lastInteractionRef.current = Date.now();
			intervalMsRef.current = ACTIVE_REFRESH_MS;
			if (wasIdle) {
				refreshStock();
				scheduleNext();
			}
		};

		const onVisibilityChange = () => {
			if (document.visibilityState === "visible") {
				lastInteractionRef.current = Date.now();
				intervalMsRef.current = ACTIVE_REFRESH_MS;
				refreshStock();
				scheduleNext();
			} else if (timerId) {
				clearTimeout(timerId);
				timerId = null;
			}
		};

		document.addEventListener("visibilitychange", onVisibilityChange);
		window.addEventListener("pointerdown", onInteraction, { passive: true });
		window.addEventListener("keydown", onInteraction, { passive: true });
		scheduleNext();

		return () => {
			isMounted = false;
			if (timerId) clearTimeout(timerId);
			document.removeEventListener("visibilitychange", onVisibilityChange);
			window.removeEventListener("pointerdown", onInteraction);
			window.removeEventListener("keydown", onInteraction);
		};
	}, [utils]);
}
