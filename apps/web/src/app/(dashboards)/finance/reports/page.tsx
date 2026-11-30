"use client";

import { Button } from "@evaluna/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@evaluna/ui/components/card";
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
	ChartNoAxesCombinedIcon,
	CopyIcon,
	DownloadIcon,
	FileTextIcon,
	TrendingDownIcon,
	TrendingUpIcon,
} from "lucide-react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { PageTransition } from "@/lib/animations";
import { useTRPC } from "@/lib/trpc/client";
import { formatCurrency } from "@/lib/utils";

export default function FinanceReportsPage() {
	const trpc = useTRPC();
	const locale = useLocale();
	const [gstRate, setGstRate] = useState<number>(5);

	const {
		data: reports,
		isLoading,
		error,
	} = trpc.finance.getFinancialReports.useQuery({});

	return (
		<PageTransition className="container mx-auto py-8">
			<div className="mb-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-center sm:gap-4">
				<div className="flex flex-col gap-1">
					<h1 className="font-bold text-foreground text-xl tracking-tight sm:text-2xl">
						Financial Reports
					</h1>
					<p className="text-muted-foreground text-xs sm:text-sm">
						Profit & Loss, Cash Flow, and Financial Analytics
					</p>
				</div>
				<div className="flex gap-1 sm:gap-2">
					<Button className="text-xs shadow-sm sm:text-sm" asChild>
						<Link href="/finance">
							<ChartNoAxesCombinedIcon className="mr-1 h-3 w-3" /> Back to
							Dashboard
						</Link>
					</Button>
					<Button variant="outline" className="text-xs shadow-sm sm:text-sm">
						<DownloadIcon className="mr-1 h-3 w-3" /> Export PDF
					</Button>
				</div>
			</div>

			{isLoading ? (
				<div className="flex h-[200px] items-center justify-center">
					Generating reports...
				</div>
			) : error ? (
				<div className="flex h-[200px] items-center justify-center text-red-500">
					Error generating financial reports
				</div>
			) : !reports ? (
				<div className="flex h-[200px] items-center justify-center text-muted-foreground text-xs sm:h-[250px] sm:text-sm">
					No report data available.
				</div>
			) : (
				<div className="grid gap-6 md:grid-cols-2">
					{/* Profit & Loss */}
					<Card className="border-border/50 bg-card/80 shadow-sm backdrop-blur-xl">
						<CardHeader>
							<CardTitle className="flex items-center gap-2 text-lg">
								<FileTextIcon className="h-5 w-5 text-blue-500" />
								Profit & Loss Statement
							</CardTitle>
							<CardDescription>Overall business profitability</CardDescription>
						</CardHeader>
						<CardContent>
							<Table>
								<TableBody>
									<TableRow>
										<TableCell className="font-medium">Total Revenue</TableCell>
										<TableCell className="text-right font-semibold text-green-600">
											{formatCurrency(reports.profitAndLoss.revenue, locale)}
										</TableCell>
									</TableRow>
									<TableRow>
										<TableCell className="font-medium text-muted-foreground">
											Less: Cost of Goods Sold
										</TableCell>
										<TableCell className="text-right text-muted-foreground">
											({formatCurrency(reports.profitAndLoss.cogs, locale)})
										</TableCell>
									</TableRow>
									<TableRow className="bg-slate-50 dark:bg-slate-800/50">
										<TableCell className="font-bold">Gross Profit</TableCell>
										<TableCell className="text-right font-bold text-blue-600">
											{formatCurrency(
												reports.profitAndLoss.grossProfit,
												locale,
											)}
										</TableCell>
									</TableRow>
									<TableRow>
										<TableCell className="font-medium text-muted-foreground">
											Less: Operating Expenses
										</TableCell>
										<TableCell className="text-right text-muted-foreground">
											(
											{formatCurrency(
												reports.profitAndLoss.operatingExpenses,
												locale,
											)}
											)
										</TableCell>
									</TableRow>
									<TableRow className="bg-slate-100 dark:bg-slate-800">
										<TableCell className="font-bold text-lg">
											Net Profit
										</TableCell>
										<TableCell
											className={`text-right font-bold text-lg ${reports.profitAndLoss.netProfit >= 0 ? "text-green-600" : "text-red-600"}`}
										>
											{formatCurrency(reports.profitAndLoss.netProfit, locale)}
										</TableCell>
									</TableRow>
								</TableBody>
							</Table>
						</CardContent>
					</Card>

					{/* Cash Flow */}
					<Card className="border-border/50 bg-card/80 shadow-sm backdrop-blur-xl">
						<CardHeader>
							<CardTitle className="flex items-center gap-2 text-lg">
								<ActivityIcon className="h-5 w-5 text-emerald-500" />
								Cash Flow Statement
							</CardTitle>
							<CardDescription>Cash inflows and outflows</CardDescription>
						</CardHeader>
						<CardContent>
							<Table>
								<TableBody>
									<TableRow>
										<TableCell className="font-medium">
											Total Cash Inflows
										</TableCell>
										<TableCell className="text-right font-semibold text-green-600">
											{formatCurrency(reports.cashFlow.inflows, locale)}
										</TableCell>
									</TableRow>
									<TableRow>
										<TableCell className="font-medium">
											Total Cash Outflows
										</TableCell>
										<TableCell className="text-right font-semibold text-red-600">
											({formatCurrency(reports.cashFlow.outflows, locale)})
										</TableCell>
									</TableRow>
									<TableRow className="bg-slate-100 dark:bg-slate-800">
										<TableCell className="font-bold text-lg">
											Net Cash Flow
										</TableCell>
										<TableCell
											className={`text-right font-bold text-lg ${reports.cashFlow.net >= 0 ? "text-green-600" : "text-red-600"}`}
										>
											{formatCurrency(reports.cashFlow.net, locale)}
										</TableCell>
									</TableRow>
								</TableBody>
							</Table>
						</CardContent>
					</Card>

					{/* Expense Breakdown */}
					<Card className="border-border/50 bg-card/80 shadow-sm backdrop-blur-xl md:col-span-2">
						<CardHeader>
							<CardTitle className="flex items-center gap-2 text-lg">
								<TrendingDownIcon className="h-5 w-5 text-orange-500" />
								Expense Breakdown
							</CardTitle>
							<CardDescription>Operating expenses by category</CardDescription>
						</CardHeader>
						<CardContent>
							<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
								{reports.expenseBreakdown.map((exp: any, idx: number) => (
									<div
										key={idx}
										className="flex items-center justify-between border-b pb-2 sm:border-0 sm:pb-0"
									>
										<span className="font-medium text-muted-foreground text-sm capitalize">
											{exp.category}
										</span>
										<span className="font-semibold text-sm">
											{formatCurrency(exp.amount, locale)}
										</span>
									</div>
								))}
								{reports.expenseBreakdown.length === 0 && (
									<div className="col-span-full py-4 text-center text-muted-foreground text-sm">
										No expenses recorded.
									</div>
								)}
							</div>
						</CardContent>
					</Card>

					{/* GST Summary Quick Copy (GSTR-1 / 3B Ready, 0 Extra Compute) */}
					{(() => {
						const grossRev = Number(reports.profitAndLoss.revenue || 0);
						const taxable = grossRev / (1 + gstRate / 100);
						const totalGst = grossRev - taxable;
						const cgst = totalGst / 2;
						const sgst = totalGst / 2;
						const copyText = [
							`Evaluna GST Summary (${gstRate}% Slab - GSTR-1 / 3B)`,
							`Gross Revenue: ₹${grossRev.toFixed(2)}`,
							`Taxable Value: ₹${taxable.toFixed(2)}`,
							`CGST (${gstRate / 2}%): ₹${cgst.toFixed(2)}`,
							`SGST (${gstRate / 2}%): ₹${sgst.toFixed(2)}`,
							`Total GST: ₹${totalGst.toFixed(2)}`,
						].join("\n");
						return (
							<Card className="border-blue-300/60 bg-blue-50/30 shadow-sm md:col-span-2 dark:border-blue-900/50 dark:bg-blue-950/20">
								<CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
									<div>
										<CardTitle className="flex items-center gap-2 text-lg">
											<FileTextIcon className="h-5 w-5 text-blue-600" />
											GST Summary Quick Copy (GSTR-1 / 3B)
										</CardTitle>
										<CardDescription>
											Instant client-side breakdown for CA / GST filing
										</CardDescription>
									</div>
									<div className="flex flex-wrap items-center gap-1.5">
										{[5, 12, 18].map((r) => (
											<Button
												key={r}
												type="button"
												size="sm"
												variant={gstRate === r ? "default" : "outline"}
												className="h-8 px-2.5 text-xs"
												onClick={() => setGstRate(r)}
											>
												{r}% GST
											</Button>
										))}
										<Button
											type="button"
											size="sm"
											onClick={() => {
												navigator.clipboard?.writeText(copyText);
												toast.success("GSTR summary copied to clipboard!");
											}}
											className="h-8 gap-1.5 bg-blue-600 text-white text-xs hover:bg-blue-700"
										>
											<CopyIcon className="h-3.5 w-3.5" />
											Copy GSTR Summary
										</Button>
									</div>
								</CardHeader>
								<CardContent>
									<div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
										<div className="rounded-lg border bg-background p-3">
											<div className="text-[11px] text-muted-foreground">
												Taxable Value
											</div>
											<div className="font-mono font-bold text-sm sm:text-base">
												{formatCurrency(taxable, locale)}
											</div>
										</div>
										<div className="rounded-lg border bg-background p-3">
											<div className="text-[11px] text-muted-foreground">
												CGST ({gstRate / 2}%)
											</div>
											<div className="font-mono font-bold text-sm sm:text-base text-blue-700 dark:text-blue-400">
												{formatCurrency(cgst, locale)}
											</div>
										</div>
										<div className="rounded-lg border bg-background p-3">
											<div className="text-[11px] text-muted-foreground">
												SGST ({gstRate / 2}%)
											</div>
											<div className="font-mono font-bold text-sm sm:text-base text-blue-700 dark:text-blue-400">
												{formatCurrency(sgst, locale)}
											</div>
										</div>
										<div className="rounded-lg border bg-background p-3">
											<div className="text-[11px] text-muted-foreground">
												Total GST
											</div>
											<div className="font-mono font-bold text-sm sm:text-base text-emerald-700 dark:text-emerald-400">
												{formatCurrency(totalGst, locale)}
											</div>
										</div>
									</div>
								</CardContent>
							</Card>
						);
					})()}
				</div>
			)}
		</PageTransition>
	);
}
