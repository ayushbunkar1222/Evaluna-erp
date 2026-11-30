"use client";

import { Button } from "@evaluna/ui/components/button";
import { SunMedium } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { toast } from "sonner";

const SUNLIGHT_KEY = "evaluna_sunlight_mode";

export function SunlightModeToggle() {
	const { setTheme } = useTheme();
	const [sunlight, setSunlight] = useState(false);

	useEffect(() => {
		if (typeof window === "undefined") return;
		const saved = localStorage.getItem(SUNLIGHT_KEY) === "1";
		setSunlight(saved);
		if (saved) {
			document.documentElement.style.filter = "contrast(1.08) brightness(1.03)";
		}
	}, []);

	const toggleSunlight = () => {
		const next = !sunlight;
		setSunlight(next);
		if (next) {
			localStorage.setItem(SUNLIGHT_KEY, "1");
			setTheme("light");
			document.documentElement.style.filter = "contrast(1.08) brightness(1.03)";
			toast.success("Sunlight High-Contrast ON");
		} else {
			localStorage.removeItem(SUNLIGHT_KEY);
			document.documentElement.style.filter = "";
			toast.info("Sunlight Mode OFF");
		}
	};

	return (
		<Button
			type="button"
			variant={sunlight ? "default" : "ghost"}
			size="icon"
			onClick={toggleSunlight}
			className={`h-8 w-8 shrink-0 ${
				sunlight
					? "bg-amber-500 text-white hover:bg-amber-600"
					: "text-muted-foreground"
			}`}
			title={sunlight ? "Sunlight Mode ON (Click to disable)" : "Sunlight High-Contrast Mode"}
			aria-label="Sunlight High-Contrast Mode"
		>
			<SunMedium className="h-4 w-4" />
		</Button>
	);
}
