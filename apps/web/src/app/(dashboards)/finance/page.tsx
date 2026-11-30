"use client";

import { Button } from "@evaluna/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@evaluna/ui/components/card";
import { Skeleton } from "@evaluna/ui/components/skeleton";
import { motion } from "framer-motion";
import {
	ActivityIcon,
	AlertCircleIcon,
	ArrowRightIcon,
	CalculatorIcon,
	ChartLineIcon,
	CreditCardIcon,
	FileTextIcon,
	FuelIcon,
	IndianRupee,
	MessageCircleIcon,
	PlusCircle,
	TrendingUpIcon,
} from "lucide-react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { useState } from "react";
import { generateDailyClosingWhatsAppLink } from "@/lib/whatsapp";
import { QuickExpenseModal } from "@/components/finance/QuickExpenseModal";
import { TransportFuelExpenseModal } from "@/components/finance/TransportFuelExpenseModal";
import {
	AnimatedCard,
	PageTransition,
	StaggerItem,
	StaggerList,
} from "@/lib/animations";
import {
	MobileCollapsibleSection,
	MobileCompactList,
	MobileHeader,
	MobileListRow,
	MobileMetricGrid,
	MobileMetricTile,
	MobileQuickAction,
	MobileQuickActionGrid,
	MobileSection,
} from "@/components/shared/mobile-dashboard";
import { useTRPC } from "@/lib/trpc/client";
import { formatCurrency } from "@/lib/utils";

export default function FinanceDashboard() {
	const trpc = useTRPC();
	const locale = useLocale();
	const [fuelModalOpen, setFuelModalOpen] = useState(false);
	const [quickExpenseModalOpen, setQuickExpenseModalOpen] = useState(false);
	const {
		data: stats,
		isLoading,
		error,
	} = trpc.finance.getDashboardStats.useQuery({});

	if (isLoading) {
		return (
			<PageTransition className="container grid min-w-0 flex-1 items-start gap-4 sm:gap-6">
				<div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center sm:gap-4">
					<div className="flex flex-col gap-1">
						<Skeleton className="h-8 w-64" />
						<Skeleton className="h-4 w-48" />
					</div>
				</div>
				<div className="grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
					{[...Array(8)].map((_, i) => (
						<Skeleton key={i} className="h-32 w-full rounded-xl" />
					))}
				</div>
			</PageTransition>
		);
	}

	if (error) {
		return (
			<div className="flex h-64 items-center justify-center text-red-500">
				Failed to load dashboard data. Please try again.
			</div>
		);
	}

	return (
		<PageTransition className="container grid min-w-0 flex-1 items-start gap-4 sm:gap-6">
			{/* Mobile-First Dedicated Layout */}
			<div className="space-y-4 md:hidden">
				<MobileHeader
					title="Finance"
					subtitle="Revenue, cash & ledger overview"
					icon={IndianRupee}
					actions={
						<>
							<Button
								size="icon"
								variant="outline"
								onClick={() => {
									const url = generateDailyClosingWhatsAppLink({
										title: "Evaluna Finance Closing Summary",
										revenue: stats?.monthlyRevenue || 0,
										cashBalance: stats?.cashBalance ?? stats?.todaysCash ?? 0,
										expenses: stats?.totalExpenses || 0,
										netProfit: stats?.netProfit || 0,
										pendingCount: stats?.unpaidInvoicesCount || 0,
									});
									window.open(url, "_blank", "noopener,noreferrer");
								}}
								className="h-9 w-9 border-green-500/40 bg-green-50/70 text-green-700 hover:bg-green-100 dark:bg-green-950/40 dark:text-green-300"
								aria-label="Send Closing Report on WhatsApp"
							>
								<MessageCircleIcon className="h-4 w-4" />
							</Button>
							<Button
								size="sm"
								onClick={() => setFuelModalOpen(true)}
								className="h-9 bg-amber-600 px-2.5 text-white text-xs hover:bg-amber-700"
							>
								<FuelIcon className="h-4 w-4" />
							</Button>
							<Button
								size="sm"
								onClick={() => setQuickExpenseModalOpen(true)}
								className="h-9 bg-blue-600 px-2.5 text-white text-xs hover:bg-blue-700"
							>
								<PlusCircle className="mr-1 h-4 w-4" />
								{locale === "hi" ? "खर्च" : "Expense"}
							</Button>
						</>
					}
				/>

				<MobileSection title="Key Metrics">
					<MobileMetricGrid cols={2}>
						<MobileMetricTile
							label="Revenue"
							value={formatCurrency(stats?.monthlyRevenue || 0, locale)}
							icon={TrendingUpIcon}
							tone="emerald"
						/>
						<MobileMetricTile
							label="Net Profit"
							value={formatCurrency(stats?.netProfit || 0, locale)}
							icon={IndianRupee}
							tone="blue"
						/>
						<MobileMetricTile
							label="Cash Balance"
							value={formatCurrency(
								stats?.cashBalance ?? stats?.todaysCash ?? 0,
								locale,
							)}
							icon={CreditCardIcon}
							tone="amber"
							href="/finance/cashbook"
						/>
						<MobileMetricTile
							label="Unpaid Invoices"
							value={stats?.unpaidInvoicesCount || 0}
							subtext="Pending"
							icon={FileTextIcon}
							tone="rose"
							href="/finance/invoices"
						/>
					</MobileMetricGrid>
				</MobileSection>

				<MobileSection title="Quick Actions">
					<MobileQuickActionGrid>
						<MobileQuickAction
							label="Invoices"
							description="Billing & dues"
							icon={FileTextIcon}
							tone="blue"
							href="/finance/invoices"
						/>
						<MobileQuickAction
							label="Transactions"
							description="All entries"
							icon={IndianRupee}
							tone="emerald"
							href="/finance/transactions"
						/>
						<MobileQuickAction
							label="Driver Cash"
							description="Collections"
							icon={CreditCardIcon}
							tone="amber"
							href="/finance/driver-collections"
						/>
						<MobileQuickAction
							label="Customer Ledgers"
							description="Receivables"
							icon={CalculatorIcon}
							tone="purple"
							href="/finance/customer-ledgers"
						/>
					</MobileQuickActionGrid>
				</MobileSection>

				<MobileSection
					title="Recent Transactions"
					actionLabel="View All"
					actionHref="/finance/transactions"
				>
					<MobileCompactList emptyText="Recent transactions will appear here">
						{(stats?.recentTransactions || []).slice(0, 5).map((tx: any) => (
							<MobileListRow
								key={tx.id}
								title={tx.description}
								subtitle={tx.date}
								rightPrimary={`${tx.type === "in" || tx.type === "credit" ? "+" : "-"}${formatCurrency(tx.amount, locale)}`}
							/>
						))}
					</MobileCompactList>
				</MobileSection>

				<MobileCollapsibleSection title="Payables, Receivables & Tax">
					<MobileMetricGrid cols={2}>
						<MobileMetricTile
							label="Receivables"
							value={formatCurrency(stats?.totalReceivables || 0, locale)}
							subtext={`Overdue: ${formatCurrency(stats?.overdueReceivables || 0, locale)}`}
							tone="blue"
						/>
						<MobileMetricTile
							label="Payables"
							value={formatCurrency(stats?.totalPayables || 0, locale)}
							subtext={`Overdue: ${formatCurrency(stats?.overduePayables || 0, locale)}`}
							tone="rose"
						/>
						<MobileMetricTile
							label="Total Expenses"
							value={formatCurrency(stats?.totalExpenses || 0, locale)}
							tone="amber"
						/>
						<MobileMetricTile
							label="GST / Tax"
							value={formatCurrency(stats?.gstLiability || 0, locale)}
							tone="purple"
						/>
					</MobileMetricGrid>
				</MobileCollapsibleSection>
			</div>

			{/* Desktop Layout (Preserved Intact) */}
			<div className="hidden md:grid md:gap-6">
			<div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center sm:gap-4">
				<div className="flex flex-col gap-1">
					<h1 className="font-bold text-foreground text-xl tracking-tight sm:text-2xl">
						Finance Dashboard
					</h1>
					<p className="text-muted-foreground text-xs sm:text-sm">
						Financial overview and monetary management
					</p>
				</div>
				<div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
					<Button
						variant="outline"
						onClick={() => {
							const url = generateDailyClosingWhatsAppLink({
								title: "Evaluna Finance Closing Summary",
								revenue: stats?.monthlyRevenue || 0,
								cashBalance: stats?.cashBalance ?? stats?.todaysCash ?? 0,
								expenses: stats?.totalExpenses || 0,
								netProfit: stats?.netProfit || 0,
								pendingCount: stats?.unpaidInvoicesCount || 0,
							});
							window.open(url, "_blank", "noopener,noreferrer");
						}}
						className="border-green-500/40 bg-green-50/70 font-semibold text-green-800 text-xs shadow-sm hover:bg-green-100 sm:text-sm dark:bg-green-950/40 dark:text-green-300"
					>
						<MessageCircleIcon className="mr-1.5 h-4 w-4 text-green-600" />
						Closing Report (WA)
					</Button>
					<Button
						onClick={() => setFuelModalOpen(true)}
						className="bg-amber-600 font-semibold text-white text-xs shadow-sm hover:bg-amber-700 sm:text-sm"
					>
						<FuelIcon className="mr-1.5 h-4 w-4" />
						{locale === "hi" ? "वाहन व ईंधन खर्च" : "Transport & Fuel Expense"}
					</Button>
					<Button
						onClick={() => setQuickExpenseModalOpen(true)}
						className="bg-blue-600 font-semibold text-white text-xs shadow-sm hover:bg-blue-700 sm:text-sm"
					>
						<PlusCircle className="mr-1.5 h-4 w-4" />
						{locale === "hi" ? "खर्च दर्ज करें" : "Record Expense"}
					</Button>
					<Button
						variant="outline"
						className="text-xs shadow-sm sm:text-sm"
						asChild
					>
						<Link href="/finance/invoices">
							<FileTextIcon className="mr-2 h-4 w-4" /> Invoices
						</Link>
					</Button>
					<Button className="text-xs shadow-sm sm:text-sm" asChild>
						<Link href="/finance/transactions">
							<IndianRupee className="mr-2 h-4 w-4" /> Transactions
						</Link>
					</Button>
				</div>
			</div>

			{/* KPI Stats Grid */}
			<StaggerList
				className="grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4"
				slow
			>
				{[
					{
						title: "Total Revenue",
						value: stats?.monthlyRevenue,
						icon: <TrendingUpIcon className="h-6 w-6 text-green-500" />,
						bg: "bg-green-500/10",
					},
					{
						title: "Total Expenses",
						value: stats?.totalExpenses,
						icon: <ChartLineIcon className="h-6 w-6 text-red-500" />,
						bg: "bg-red-500/10",
					},
					{
						title: "Gross Profit",
						value: stats?.grossProfit,
						icon: <IndianRupee className="h-6 w-6 text-blue-500" />,
						bg: "bg-blue-500/10",
					},
					{
						title: "Net Profit",
						value: stats?.netProfit,
						icon: <IndianRupee className="h-6 w-6 text-emerald-500" />,
						bg: "bg-emerald-500/10",
					},
					{
						title: "Cash Balance",
						value: stats?.cashBalance ?? stats?.todaysCash,
						icon: <CreditCardIcon className="h-6 w-6 text-yellow-500" />,
						bg: "bg-yellow-500/10",
					},
					{
						title: "Accounts Receivable",
						value: stats?.totalReceivables,
						icon: <FileTextIcon className="h-6 w-6 text-indigo-500" />,
						bg: "bg-indigo-500/10",
					},
					{
						title: "Accounts Payable",
						value: stats?.totalPayables,
						icon: <FileTextIcon className="h-6 w-6 text-orange-500" />,
						bg: "bg-orange-500/10",
					},
					{
						title: "Overdue Receivables",
						value: stats?.overdueReceivables,
						icon: <AlertCircleIcon className="h-6 w-6 text-red-600" />,
						bg: "bg-red-600/10",
					},
					{
						title: "Overdue Payables",
						value: stats?.overduePayables,
						icon: <AlertCircleIcon className="h-6 w-6 text-orange-600" />,
						bg: "bg-orange-600/10",
					},
					{
						title: "GST/Tax Payable",
						value: stats?.gstLiability,
						icon: <CalculatorIcon className="h-6 w-6 text-purple-500" />,
						bg: "bg-purple-500/10",
					},
				].map((kpi, index) => (
					<StaggerItem key={index}>
						<AnimatedCard>
							<Card className="group border-border/50 bg-card/80 shadow-sm backdrop-blur-xl transition-all hover:shadow-md">
								<CardContent className="p-4 sm:p-6">
									<div className="flex flex-col items-center gap-1 text-center sm:gap-2">
										<div
											className={`transition_transform mb-1 flex h-10 w-10 items-center justify-center rounded-full ${kpi.bg} group-hover:scale-110 sm:mb-2 sm:h-12 sm:w-12`}
										>
											{kpi.icon}
										</div>
										<h3 className="font-semibold text-base sm:text-lg">
											{kpi.title}
										</h3>
										<p className="text-muted-foreground text-xs sm:text-sm">
											{formatCurrency(kpi.value || 0, locale)}
										</p>
									</div>
								</CardContent>
							</Card>
						</AnimatedCard>
					</StaggerItem>
				))}

				<StaggerItem>
					<AnimatedCard>
						<Card className="group border-border/50 bg-card/80 shadow-sm backdrop-blur-xl transition-all hover:shadow-md">
							<CardContent className="p-4 sm:p-6">
								<div className="flex flex-col items-center gap-1 text-center sm:gap-2">
									<div className="transition_transform mb-1 flex h-10 w-10 items-center justify-center rounded-full bg-blue-500/10 group-hover:scale-110 sm:mb-2 sm:h-12 sm:w-12">
										<FileTextIcon className="h-6 w-6 text-blue-500" />
									</div>
									<h3 className="font-semibold text-base sm:text-lg">
										Unpaid Invoices
									</h3>
									<p className="text-muted-foreground text-xs sm:text-sm">
										{stats?.unpaidInvoicesCount || 0} pending
									</p>
								</div>
							</CardContent>
						</Card>
					</AnimatedCard>
				</StaggerItem>
			</StaggerList>

			{/* Recent Transactions */}
			<motion.div
				initial={{ opacity: 0, y: 20 }}
				animate={{ opacity: 1, y: 0 }}
				transition={{ duration: 0.5, delay: 0.3 }}
			>
				<Card className="border-border/50 bg-card/50 shadow-sm">
					<CardHeader className="flex flex-row items-center justify-between pb-1 sm:pb-2">
						<div className="space-y-0.5">
							<CardTitle className="text-base sm:text-lg">
								Recent Transactions
							</CardTitle>
							<CardDescription className="text-xs sm:text-sm">
								Latest financial transactions
							</CardDescription>
						</div>
						<Button variant="ghost" size="sm" asChild>
							<Link href="/finance/transactions">
								View All <ArrowRightIcon className="ml-2 h-4 w-4" />
							</Link>
						</Button>
					</CardHeader>
					<CardContent className="pt-1 sm:pt-2">
						{stats?.recentTransactions?.length ? (
							<div className="space-y-4">
								{stats.recentTransactions.map((tx: any) => (
									<div
										key={tx.id}
										className="flex items-center justify-between border-b pb-2 last:border-0 last:pb-0"
									>
										<div>
											<p className="font-medium text-sm">{tx.description}</p>
											<p className="text-muted-foreground text-xs">{tx.date}</p>
										</div>
										<div
											className={`font-medium ${tx.type === "in" || tx.type === "credit" ? "text-green-600" : "text-red-600"}`}
										>
											{tx.type === "in" || tx.type === "credit" ? "+" : "-"}
											{formatCurrency(tx.amount, locale)}
										</div>
									</div>
								))}
							</div>
						) : (
							<div className="flex h-[120px] items-center justify-center text-muted-foreground text-xs sm:h-[150px] sm:text-sm">
								Recent transactions will appear here
							</div>
						)}
					</CardContent>
				</Card>
			</motion.div>
			</div>

			{/* Transport & Fuel Expense Modal */}
			<TransportFuelExpenseModal
				open={fuelModalOpen}
				onOpenChange={setFuelModalOpen}
			/>

			{/* Quick Business Expense Modal */}
			<QuickExpenseModal
				open={quickExpenseModalOpen}
				onOpenChange={setQuickExpenseModalOpen}
			/>
		</PageTransition>
	);
}
