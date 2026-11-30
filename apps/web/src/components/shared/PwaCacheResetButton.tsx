"use client";

import { Button } from "@evaluna/ui/components/button";
import { RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

export function PwaCacheResetButton({
	className = "",
}: {
	className?: string;
}) {
	const [clearing, setClearing] = useState(false);

	const handleClearCache = async () => {
		setClearing(true);
		try {
			if (typeof window !== "undefined" && "caches" in window) {
				const keys = await caches.keys();
				await Promise.all(keys.map((k) => caches.delete(k)));
			}
			if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
				const regs = await navigator.serviceWorker.getRegistrations();
				await Promise.all(regs.map((r) => r.unregister()));
			}
			toast.success("Browser PWA cache cleared! Reloading...");
			setTimeout(() => {
				window.location.reload();
			}, 400);
		} catch {
			toast.error("Could not clear browser cache");
			setClearing(false);
		}
	};

	return (
		<Button
			type="button"
			variant="outline"
			size="sm"
			disabled={clearing}
			onClick={handleClearCache}
			className={`gap-1.5 border-rose-300/70 bg-rose-50/60 text-rose-800 text-xs hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200 ${className}`}
			title="Clear stuck browser & PWA cache and reload fresh"
		>
			{clearing ? (
				<RefreshCw className="h-3.5 w-3.5 animate-spin" />
			) : (
				<Trash2 className="h-3.5 w-3.5 text-rose-600" />
			)}
			<span>{clearing ? "Clearing..." : "Reset PWA Cache"}</span>
		</Button>
	);
}
