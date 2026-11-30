"use client";

import { Button } from "@evaluna/ui/components/button";
import { Input } from "@evaluna/ui/components/input";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@evaluna/ui/components/table";
import {
	ActivityIcon,
	CheckCircle2Icon,
	ChevronLeftIcon,
	ChevronRightIcon,
	FileTextIcon,
	SearchIcon,
} from "lucide-react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { useMemo, useState } from "react";
import { PageTransition } from "@/lib/animations";
import { useTRPC } from "@/lib/trpc/client";
import { formatCurrency } from "@/lib/utils";

export default function FinanceInvoicesPage() {
	const trpc = useTRPC();
	const locale = useLocale();

	const [page, setPage] = useState(1);
	const [search, setSearch] = useState("");
	const limit = 10;

	const { data, isLoading, error } = trpc.finance.getInvoices.useQuery({
		page,
		limit,
		search,
	});

	const invoices = data?.items || [];
	const totalPages = data?.pages || 1;

	// Client-side Overdue Bakaya Aging Buckets (0-7d, 8-30d, 30d+) — 0 extra API calls
	const agingBuckets = useMemo(() => {
		const now = Date.now();
		const result = {
			d0to7: { count: 0, amount: 0 },
			d8to30: { count: 0, amount: 0 },
			d30plus: { count: 0, amount: 0 },
		};
		for (const inv of invoices) {
			const status = String(inv.status || "").toLowerCase();
			if (status === "paid" || status === "completed" || status === "cancelled") {
				continue;
			}
			const amt = Number(inv.total_amount ?? inv.amount ?? 0);
			if (amt <= 0) continue;
			const createdMs = inv.created_at
				? new Date(inv.created_at).getTime()
				: inv.date
					? new Date(inv.date).getTime()
					: now;
			const ageDays = Math.max(0, Math.floor((now - createdMs) / 86400000));
			if (ageDays <= 7) {
				result.d0to7.count++;
				result.d0to7.amount += amt;
			} else if (ageDays <= 30) {
				result.d8to30.count++;
				result.d8to30.amount += amt;
			} else {
				result.d30plus.count++;
				result.d30plus.amount += amt;
			}
		}
		return result;
	}, [invoices]);

	return (
		<PageTransition className="container mx-auto py-8">
			<div className="mb-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-center sm:gap-4">
				<div className="flex flex-col gap-1">
					<h1 className="font-bold text-foreground text-xl tracking-tight sm:text-2xl">
						Invoices
					</h1>
					<p className="text-muted-foreground text-xs sm:text-sm">
						View and manage invoices
					</p>
				</div>
				<div className="flex gap-1 sm:gap-2">
					<Button className="text-xs shadow-sm sm:text-sm" asChild>
						<Link href="/finance">
							<FileTextIcon className="mr-1 h-3 w-3" /> Back to Dashboard
						</Link>
					</Button>
				</div>
			</div>

			{/* Overdue Bakaya Aging Buckets */}
			<div className="mb-4 grid grid-cols-3 gap-2 sm:gap-4">
				<div className="rounded-lg border border-amber-300/60 bg-amber-50/50 p-2.5 sm:p-3 dark:border-amber-800/60 dark:bg-amber-950/20">
					<div className="text-[10px] sm:text-xs font-semibold text-amber-800 dark:text-amber-300">
						0–7 Days Due ({agingBuckets.d0to7.count})
					</div>
					<div className="font-mono font-bold text-sm sm:text-lg text-amber-900 dark:text-amber-200 truncate">
						{formatCurrency(agingBuckets.d0to7.amount, locale)}
					</div>
				</div>
				<div className="rounded-lg border border-orange-300/60 bg-orange-50/50 p-2.5 sm:p-3 dark:border-orange-800/60 dark:bg-orange-950/20">
					<div className="text-[10px] sm:text-xs font-semibold text-orange-800 dark:text-orange-300">
						8–30 Days Due ({agingBuckets.d8to30.count})
					</div>
					<div className="font-mono font-bold text-sm sm:text-lg text-orange-900 dark:text-orange-200 truncate">
						{formatCurrency(agingBuckets.d8to30.amount, locale)}
					</div>
				</div>
				<div className="rounded-lg border border-red-300/60 bg-red-50/50 p-2.5 sm:p-3 dark:border-red-800/60 dark:bg-red-950/20">
					<div className="text-[10px] sm:text-xs font-semibold text-red-800 dark:text-red-300">
						30+ Days Overdue ({agingBuckets.d30plus.count})
					</div>
					<div className="font-mono font-bold text-sm sm:text-lg text-red-900 dark:text-red-200 truncate">
						{formatCurrency(agingBuckets.d30plus.amount, locale)}
					</div>
				</div>
			</div>

			<div className="mb-4 flex max-w-sm items-center">
				<Input
					placeholder="Search invoice number..."
					value={search}
					onChange={(e) => {
						setSearch(e.target.value);
						setPage(1);
					}}
					className="w-full"
				/>
			</div>

			{isLoading ? (
				<div className="flex h-[200px] items-center justify-center">
					Loading...
				</div>
			) : error ? (
				<div className="flex h-[200px] items-center justify-center text-red-500">
					Error loading invoices
				</div>
			) : !invoices || invoices.length === 0 ? (
				<div className="flex h-[200px] items-center justify-center text-muted-foreground text-xs sm:h-[250px] sm:text-sm">
					No invoices found
				</div>
			) : (
				<div className="overflow-x-auto rounded-md border">
					<Table className="w-full">
						<TableHeader>
							<TableRow>
								<TableHead className="text-left font-semibold">
									Invoice #
								</TableHead>
								<TableHead className="text-left font-semibold">Date</TableHead>
								<TableHead className="text-left font-semibold">
									Customer
								</TableHead>
								<TableHead className="text-left font-semibold">
									Amount
								</TableHead>
								<TableHead className="text-left font-semibold">
									Status
								</TableHead>
								<TableHead className="text-left font-semibold">
									Actions
								</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{invoices.map((inv: any) => (
								<TableRow key={inv.id}>
									<TableCell>#{inv.id}</TableCell>
									<TableCell>{inv.date}</TableCell>
									<TableCell>{inv.customer_name}</TableCell>
									<TableCell>
										{formatCurrency(Number(inv.amount), locale)}
									</TableCell>
									<TableCell>
										<span
											className={`rounded-full px-2 py-0.5 text-xs ${inv.status === "paid" || inv.status === "completed" ? "bg-green-100 text-green-800" : inv.status === "pending" ? "bg-yellow-100 text-yellow-800" : inv.status === "cancelled" ? "bg-red-100 text-red-800" : "bg-gray-100 text-gray-800"}`}
										>
											{inv.status.charAt(0).toUpperCase() + inv.status.slice(1)}
										</span>
									</TableCell>
									<TableCell className="flex flex-row gap-2">
										<Button
											variant="outline"
											size="sm"
											onClick={() => alert(`View invoice ${inv.id}`)}
										>
											<SearchIcon className="mr-1 h-3 w-3" /> View
										</Button>
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				</div>
			)}

			{!isLoading && !error && totalPages > 1 && (
				<div className="mt-4 flex items-center justify-end space-x-2">
					<Button
						variant="outline"
						size="sm"
						onClick={() => setPage((p) => Math.max(1, p - 1))}
						disabled={page === 1}
					>
						<ChevronLeftIcon className="h-4 w-4" />
						Previous
					</Button>
					<span className="font-medium text-sm">
						Page {page} of {totalPages}
					</span>
					<Button
						variant="outline"
						size="sm"
						onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
						disabled={page === totalPages}
					>
						Next
						<ChevronRightIcon className="h-4 w-4" />
					</Button>
				</div>
			)}
		</PageTransition>
	);
}
