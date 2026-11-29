import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@evaluna/ui/components/card";
import { cn } from "@evaluna/ui/lib/utils";
import { ArrowDown, ArrowUp } from "lucide-react";

interface KpiCardProps {
	title: string;
	value: string | number;
	icon: React.ElementType;
	trend?: number; // percentage change
	trendLabel?: string;
	description?: string;
}

export function KpiCard({
	title,
	value,
	icon: Icon,
	trend,
	trendLabel,
	description,
}: KpiCardProps) {
	return (
		<Card className="transition-shadow hover:shadow-md">
			<CardHeader className="flex flex-row items-center justify-between space-y-0 p-3 pb-1.5 sm:p-6 sm:pb-2">
				<CardTitle className="font-medium text-muted-foreground text-xs sm:text-sm">
					{title}
				</CardTitle>
				<div className="rounded-lg bg-primary/10 p-1.5 sm:p-2">
					<Icon className="h-3.5 w-3.5 text-primary sm:h-4 sm:w-4" />
				</div>
			</CardHeader>
			<CardContent className="p-3 pt-0 sm:p-6 sm:pt-0">
				<div className="font-bold text-lg sm:text-2xl">{value}</div>

				{trend !== undefined ? (
					<div className="mt-1 flex items-center gap-1">
						<span
							className={cn(
								"flex items-center font-medium text-xs",
								trend > 0
									? "text-emerald-500"
									: trend < 0
										? "text-rose-500"
										: "text-muted-foreground",
							)}
						>
							{trend > 0 ? (
								<ArrowUp className="mr-0.5 h-3 w-3" />
							) : trend < 0 ? (
								<ArrowDown className="mr-0.5 h-3 w-3" />
							) : null}
							{Math.abs(trend)}%
						</span>
						{trendLabel && (
							<span className="text-muted-foreground text-xs">
								{trendLabel}
							</span>
						)}
					</div>
				) : description ? (
					<p className="mt-1 text-muted-foreground text-xs">{description}</p>
				) : null}
			</CardContent>
		</Card>
	);
}
