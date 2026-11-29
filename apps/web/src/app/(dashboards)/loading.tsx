import { Skeleton } from "@evaluna/ui/components/skeleton";

export default function DashboardLoading() {
	return (
		<div className="w-full min-w-0 max-w-full space-y-4 p-1 sm:p-2">
			<div className="flex items-center justify-between gap-3 rounded-xl border border-border/50 bg-card/70 p-3">
				<div className="flex items-center gap-2.5">
					<Skeleton className="h-9 w-9 rounded-lg" />
					<div className="space-y-1.5">
						<Skeleton className="h-4 w-32" />
						<Skeleton className="h-3 w-44" />
					</div>
				</div>
				<Skeleton className="h-9 w-16 rounded-md" />
			</div>

			<div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
				<Skeleton className="h-[72px] rounded-xl" />
				<Skeleton className="h-[72px] rounded-xl" />
				<Skeleton className="h-[72px] rounded-xl" />
				<Skeleton className="h-[72px] rounded-xl" />
			</div>

			<div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
				<Skeleton className="h-[56px] rounded-xl" />
				<Skeleton className="h-[56px] rounded-xl" />
				<Skeleton className="h-[56px] rounded-xl" />
				<Skeleton className="h-[56px] rounded-xl" />
			</div>

			<Skeleton className="h-48 w-full rounded-xl" />
		</div>
	);
}
