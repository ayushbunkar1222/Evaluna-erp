"use client";

import { Badge } from "@evaluna/ui/components/badge";
import { Button } from "@evaluna/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@evaluna/ui/components/card";
import {
	AlertTriangleIcon,
	CalendarDaysIcon,
	CheckCircle2Icon,
	ChevronRightIcon,
	ClockIcon,
	FileCheckIcon,
	HistoryIcon,
	IndianRupeeIcon,
	Loader2Icon,
	MessageCircleIcon,
	PlayIcon,
	TruckIcon,
	UsersIcon,
	XCircleIcon,
} from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { generateDailyClosingWhatsAppLink } from "@/lib/whatsapp";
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

export default function ManagerDashboard() {
	const t = useTranslations("manager");
	const locale = useLocale();
	const trpc = useTRPC();
	const utils = trpc.useUtils();

	// Queries Sourced Entirely From Real DB (Cached with staleTime, no redundant polling)
	const { data: stats, isLoading: statsLoading } =
		trpc.manager.getDashboardStats.useQuery(undefined, {
			staleTime: 5 * 60 * 1000,
			refetchOnWindowFocus: false,
		});
	const { data: employees = [], isLoading: employeesLoading } =
		trpc.manager.getEmployees.useQuery(undefined, {
			staleTime: 5 * 60 * 1000,
			refetchOnWindowFocus: false,
		});
	const { data: pendingApprovals = [], isLoading: approvalsLoading } =
		trpc.manager.getApprovals.useQuery(
			{ status: "pending" },
			{
				staleTime: 5 * 60 * 1000,
				refetchOnWindowFocus: false,
			},
		);
	const { data: exceptions = [], isLoading: exceptionsLoading } =
		trpc.manager.getExceptions.useQuery(undefined, {
			staleTime: 5 * 60 * 1000,
			refetchOnWindowFocus: false,
		});
	const { data: workload = [] } = trpc.manager.getWorkload.useQuery(undefined, {
		staleTime: 5 * 60 * 1000,
		refetchOnWindowFocus: false,
	});
	const { data: activity = [] } = trpc.manager.getActivity.useQuery(undefined, {
		staleTime: 5 * 60 * 1000,
		refetchOnWindowFocus: false,
	});
	const { data: weeklyMetrics = [] } =
		trpc.reports.getDailyBranchMetrics.useQuery(
			{ limit: 7 },
			{ staleTime: 5 * 60 * 1000, refetchOnWindowFocus: false },
		);

	const weeklySummary = weeklyMetrics.reduce(
		(acc, row) => {
			acc.orders += Number(row.total_orders || 0);
			acc.completed += Number(row.completed_orders || 0);
			acc.revenue += Number(row.total_revenue || 0);
			acc.discount += Number(row.total_discount || 0);
			return acc;
		},
		{ orders: 0, completed: 0, revenue: 0, discount: 0 },
	);

	// Mutations Sourced Entirely From Real DB
	const reviewApprovalMutation = trpc.manager.reviewApproval.useMutation({
		onSuccess: () => {
			toast.success("Approval request processed successfully");
			utils.manager.getDashboardStats.invalidate();
			utils.manager.getApprovals.invalidate();
			utils.manager.getLeaveRequests.invalidate();
			utils.manager.getExpenses.invalidate();
		},
		onError: (err) => {
			toast.error(`Approval action failed: ${err.message}`);
		},
	});

	const handleAction = async (
		approvalId: number,
		decision: "approved" | "rejected",
	) => {
		await reviewApprovalMutation.mutateAsync({
			approvalId,
			decision,
		});
	};

	const handleBulkApproveAll = async () => {
		if (pendingApprovals.length === 0) return;
		const targets = pendingApprovals.slice(0, 10);
		for (const app of targets) {
			await reviewApprovalMutation.mutateAsync({
				approvalId: app.id,
				decision: "approved",
			});
		}
		toast.success(`Approved ${targets.length} pending request(s)!`);
	};

	const openShiftHandoverWhatsApp = () => {
		const pendingRoutes = (stats as any)?.pendingRoutesCount ?? 0;
		const msg = [
			`*Evaluna Shift Handover Summary*`,
			`Pending Dispatch/Routes: ${pendingRoutes}`,
			`Pending Approvals: ${pendingApprovals.length}`,
			`Open Exceptions: ${exceptions.length}`,
			`7d Revenue: ${formatCurrency(weeklySummary.revenue, locale)} (${weeklySummary.orders} orders)`,
		].join("\n");
		window.open(
			`https://wa.me/?text=${encodeURIComponent(msg)}`,
			"_blank",
			"noopener,noreferrer",
		);
	};

	const isPageLoading =
		statsLoading || employeesLoading || approvalsLoading || exceptionsLoading;

	if (isPageLoading) {
		return (
			<div className="flex h-[80vh] items-center justify-center">
				<Loader2Icon className="h-8 w-8 animate-spin text-blue-500" />
			</div>
		);
	}

	return (
		<PageTransition className="space-y-6">
			{/* Mobile-First Dedicated Layout */}
			<div className="space-y-4 md:hidden">
				<MobileHeader
					title={t("managerControlCenter")}
					subtitle={t("managerControlSub")}
					icon={UsersIcon}
					actions={
						<div className="flex items-center gap-1.5">
							<Button
								size="icon"
								variant="outline"
								className="h-9 w-9 border-green-500/40 bg-green-50/70 text-green-700 hover:bg-green-100 dark:bg-green-950/40 dark:text-green-300"
								onClick={() => {
									const url = generateDailyClosingWhatsAppLink({
										title: "Evaluna Manager Summary",
										revenue: weeklySummary.revenue || 0,
										pendingCount: approvals.length + exceptions.length,
									});
									window.open(url, "_blank", "noopener,noreferrer");
								}}
								aria-label="Send Summary on WhatsApp"
							>
								<MessageCircleIcon className="h-4 w-4" />
							</Button>
							<Button size="sm" className="h-9 px-2.5 text-xs" asChild>
								<Link href="/manager/tasks">
									<PlayIcon className="mr-1 h-3.5 w-3.5" /> Task
								</Link>
							</Button>
						</div>
					}
				/>

				<MobileSection title="Summary Metrics">
					<MobileMetricGrid cols={2}>
						<MobileMetricTile
							label="7d Revenue"
							value={formatCurrency(weeklySummary.revenue, locale)}
							subtext={`${weeklySummary.orders} orders`}
							icon={IndianRupeeIcon}
							tone="emerald"
							href="/manager/reports"
						/>
						<MobileMetricTile
							label="Pending Approvals"
							value={pendingApprovals.length}
							subtext="Needs review"
							icon={FileCheckIcon}
							tone="amber"
							href="/manager/approvals"
						/>
						<MobileMetricTile
							label="Exceptions"
							value={exceptions.length}
							subtext="Alerts"
							icon={AlertTriangleIcon}
							tone="rose"
							href="/manager/exceptions"
						/>
						<MobileMetricTile
							label="Active Team"
							value={employees.length}
							subtext="Staff online"
							icon={UsersIcon}
							tone="blue"
							href="/manager/team"
						/>
					</MobileMetricGrid>
				</MobileSection>

				<MobileSection title="Quick Actions">
					<MobileQuickActionGrid>
						<MobileQuickAction
							label="Team Tasks"
							description="Assign & track"
							icon={PlayIcon}
							tone="blue"
							href="/manager/tasks"
						/>
						<MobileQuickAction
							label="Approvals"
							description="Leaves & expenses"
							icon={FileCheckIcon}
							tone="amber"
							badge={pendingApprovals.length}
							href="/manager/approvals"
						/>
						<MobileQuickAction
							label="Van Planning"
							description="Stock & routes"
							icon={TruckIcon}
							tone="purple"
							href="/manager/van-stock-planning"
						/>
						<MobileQuickAction
							label="Activity Log"
							description="Live timeline"
							icon={HistoryIcon}
							tone="cyan"
							href="/manager/activity"
						/>
					</MobileQuickActionGrid>
				</MobileSection>

				<MobileSection
					title="Pending Approvals"
					actionLabel="View All"
					actionHref="/manager/approvals"
				>
					<MobileCompactList emptyText="No pending approvals">
						{pendingApprovals.slice(0, 4).map((app: any) => (
							<MobileListRow
								key={app.id}
								title={app.title || app.type || `Approval #${app.id}`}
								subtitle={app.requester_name || app.description || "Pending"}
								actions={
									<div className="flex items-center gap-1">
										<Button
											size="icon"
											variant="outline"
											className="h-9 w-9 border-emerald-500/40 text-emerald-600"
											disabled={reviewApprovalMutation.isPending}
											onClick={() => handleAction(app.id, "approved")}
											aria-label="Approve"
										>
											<CheckCircle2Icon className="h-4 w-4" />
										</Button>
										<Button
											size="icon"
											variant="outline"
											className="h-9 w-9 border-rose-500/40 text-rose-600"
											disabled={reviewApprovalMutation.isPending}
											onClick={() => handleAction(app.id, "rejected")}
											aria-label="Reject"
										>
											<XCircleIcon className="h-4 w-4" />
										</Button>
									</div>
								}
							/>
						))}
					</MobileCompactList>
				</MobileSection>

				<MobileCollapsibleSection
					title="Exceptions & Alerts"
					badge={exceptions.length}
				>
					<MobileCompactList emptyText={t("allSystemsNormal")}>
						{exceptions.slice(0, 5).map((exc: any, idx: number) => (
							<MobileListRow
								key={exc.id || idx}
								title={exc.title || exc.type || "Alert"}
								subtitle={exc.description || exc.message}
								icon={AlertTriangleIcon}
							/>
						))}
					</MobileCompactList>
				</MobileCollapsibleSection>

				<MobileCollapsibleSection
					title={t("liveTeamTimeline")}
					badge={activity.length}
				>
					<MobileCompactList emptyText={t("noTeamActivityLogged")}>
						{activity.slice(0, 5).map((act: any) => (
							<MobileListRow
								key={act.id}
								title={act.action}
								subtitle={new Date(act.created_at || "").toLocaleString()}
								icon={HistoryIcon}
							/>
						))}
					</MobileCompactList>
				</MobileCollapsibleSection>
			</div>

			{/* Desktop Layout (Preserved Intact) */}
			<div className="hidden md:block md:space-y-6">
			{/* Page Header */}
			<div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
				<div>
					<h1 className="font-bold text-slate-900 text-xl tracking-tight sm:text-2xl dark:text-slate-100">
						{t("managerControlCenter")}
					</h1>
					<p className="text-slate-500 text-xs sm:text-sm dark:text-slate-400">
						{t("managerControlSub")}
					</p>
				</div>
				<div className="flex gap-2">
					<Button variant="outline" size="sm" asChild>
						<Link href="/manager/activity">{t("teamActivityLog")}</Link>
					</Button>
					<Button size="sm" asChild>
						<Link href="/manager/tasks">{t("createTeamTask")}</Link>
					</Button>
				</div>
			</div>

			{/* 7-Day Pre-Computed Sales Rollup (daily_branch_metrics) */}
			{weeklyMetrics.length > 0 && (
				<Card className="shadow-sm">
					<CardContent className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4">
						<div>
							<p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
								7d Revenue (Rollup)
							</p>
							<p className="text-base font-bold text-slate-900 dark:text-slate-100">
								{formatCurrency(weeklySummary.revenue, locale)}
							</p>
						</div>
						<div>
							<p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
								7d Orders
							</p>
							<p className="text-base font-bold text-slate-900 dark:text-slate-100">
								{weeklySummary.orders}
							</p>
						</div>
						<div>
							<p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
								7d Completed
							</p>
							<p className="text-base font-bold text-emerald-600">
								{weeklySummary.completed}
							</p>
						</div>
						<div>
							<p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
								7d Discounts
							</p>
							<p className="text-base font-bold text-slate-900 dark:text-slate-100">
								{formatCurrency(weeklySummary.discount, locale)}
							</p>
						</div>
					</CardContent>
				</Card>
			)}

			{/* KPI Cards Grid */}
			<div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
				<Card className="shadow-sm overflow-hidden">
					<CardContent className="flex items-center gap-2.5 p-3 sm:p-4">
						<div className="shrink-0 rounded-xl bg-blue-50 p-2 text-blue-600 dark:bg-blue-950/40 sm:p-2.5">
							<UsersIcon className="h-5 w-5" />
						</div>
						<div className="min-w-0 flex-1 overflow-hidden">
							<p className="truncate font-semibold text-[11px] text-muted-foreground uppercase tracking-wider">
								{t("totalTeam")}
							</p>
							<h3 className="truncate font-bold text-base sm:text-lg text-slate-900 dark:text-slate-100 tracking-tight">
								{stats?.totalEmployees ?? 0}
							</h3>
						</div>
					</CardContent>
				</Card>

				<Card className="border-l-4 border-l-green-500 shadow-sm overflow-hidden">
					<CardContent className="flex items-center gap-2.5 p-3 sm:p-4">
						<div className="shrink-0 rounded-xl bg-green-50 p-2 text-green-600 dark:bg-green-950/40 sm:p-2.5">
							<ClockIcon className="h-5 w-5" />
						</div>
						<div className="min-w-0 flex-1 overflow-hidden">
							<p className="truncate font-semibold text-[11px] text-muted-foreground uppercase tracking-wider">
								{t("presentToday")}
							</p>
							<h3 className="truncate font-bold text-base sm:text-lg text-green-600 tracking-tight">
								{stats?.presentToday ?? 0}
							</h3>
						</div>
					</CardContent>
				</Card>

				{/* NEW: Confirmed Orders Awaiting Route Dispatch */}
				<Link href="/manager/dispatch" className="block min-w-0">
					<Card className="border-l-4 border-l-blue-500 shadow-sm transition-all hover:shadow-md overflow-hidden h-full">
						<CardContent className="flex items-center gap-2.5 p-3 sm:p-4">
							<div className="shrink-0 rounded-xl bg-blue-50 p-2 text-blue-600 dark:bg-blue-950/40 sm:p-2.5">
								<TruckIcon className="h-5 w-5" />
							</div>
							<div className="min-w-0 flex-1 overflow-hidden">
								<p className="truncate font-semibold text-[11px] text-muted-foreground uppercase tracking-wider">
									Dispatch Queue
								</p>
								<h3 className="truncate font-bold text-base sm:text-lg text-blue-600 tracking-tight">
									{(stats as any)?.pendingRoutesCount ?? 0}
								</h3>
							</div>
						</CardContent>
					</Card>
				</Link>

				<Card className="border-l-4 border-l-amber-500 shadow-sm overflow-hidden">
					<CardContent className="flex items-center gap-2.5 p-3 sm:p-4">
						<div className="shrink-0 rounded-xl bg-amber-50 p-2 text-amber-600 dark:bg-amber-950/40 sm:p-2.5">
							<FileCheckIcon className="h-5 w-5" />
						</div>
						<div className="min-w-0 flex-1 overflow-hidden">
							<p className="truncate font-semibold text-[11px] text-muted-foreground uppercase tracking-wider">
								{t("pendingApprovals")}
							</p>
							<h3 className="truncate font-bold text-base sm:text-lg text-amber-600 tracking-tight">
								{stats?.pendingApprovals ?? 0}
							</h3>
						</div>
					</CardContent>
				</Card>

				<Card className="border-l-4 border-l-emerald-500 shadow-sm overflow-hidden">
					<CardContent className="flex items-center gap-2.5 p-3 sm:p-4">
						<div className="shrink-0 rounded-xl bg-emerald-50 p-2 text-emerald-600 dark:bg-emerald-950/40 sm:p-2.5">
							<IndianRupeeIcon className="h-5 w-5" />
						</div>
						<div className="min-w-0 flex-1 overflow-hidden">
							<p
								className="truncate font-semibold text-[11px] text-muted-foreground uppercase tracking-wider"
								title={t("driverCashColl")}
							>
								{t("driverCashColl")}
							</p>
							<h3
								className="truncate font-bold text-xs sm:text-sm lg:text-xs xl:text-base text-emerald-600 tracking-tight"
								title={`₹${(stats?.driverCashCollected ?? 0).toLocaleString("en-IN")}`}
							>
								₹{(stats?.driverCashCollected ?? 0).toLocaleString("en-IN")}
							</h3>
						</div>
					</CardContent>
				</Card>

				<Card className="border-l-4 border-l-red-500 shadow-sm overflow-hidden">
					<CardContent className="flex items-center gap-2.5 p-3 sm:p-4">
						<div className="shrink-0 rounded-xl bg-red-50 p-2 text-red-600 dark:bg-red-950/40 sm:p-2.5">
							<AlertTriangleIcon className="h-5 w-5" />
						</div>
						<div className="min-w-0 flex-1 overflow-hidden">
							<p className="truncate font-semibold text-[11px] text-muted-foreground uppercase tracking-wider">
								{t("overdueTasks")}
							</p>
							<h3 className="truncate font-bold text-base sm:text-lg text-red-600 tracking-tight">
								{stats?.overdueTasks ?? 0}
							</h3>
						</div>
					</CardContent>
				</Card>
			</div>

			<div className="grid gap-6 md:grid-cols-3">
				{/* Left / Main operational area */}
				<div className="space-y-6 md:col-span-2">
					{/* Route & Driver Assignment Highlight Banner */}
					{((stats as any)?.pendingRoutesCount ?? 0) > 0 && (
						<Card className="border-blue-200 bg-gradient-to-r from-blue-50 to-indigo-50/30 shadow-sm dark:border-blue-900/50 dark:from-blue-950/30 dark:to-indigo-950/20">
							<CardContent className="flex flex-col items-start justify-between gap-4 p-4 sm:flex-row sm:items-center">
								<div className="flex items-center gap-3">
									<div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
										<TruckIcon className="h-5 w-5" />
									</div>
									<div>
										<h4 className="font-bold text-blue-950 text-sm dark:text-blue-200">
											{(stats as any)?.pendingRoutesCount} Confirmed Order(s) Awaiting Driver & Route
										</h4>
										<p className="text-blue-700 text-xs dark:text-blue-300">
											Assign driver and vehicle now to dispatch orders to the Picker & Packer queue.
										</p>
									</div>
								</div>
								<Button size="sm" className="bg-blue-600 text-white shadow hover:bg-blue-700" asChild>
									<Link href="/manager/dispatch">
										Assign Route & Driver <ChevronRightIcon className="ml-1 h-4 w-4" />
									</Link>
								</Button>
							</CardContent>
						</Card>
					)}

					{/* Shift Handover Summary Card (1-Tap WhatsApp) */}
					<Card className="border-emerald-300/60 bg-emerald-50/40 shadow-xs dark:border-emerald-900/50 dark:bg-emerald-950/20">
						<CardContent className="flex flex-col items-start justify-between gap-3 p-4 sm:flex-row sm:items-center">
							<div className="space-y-0.5">
								<div className="font-bold text-sm text-emerald-900 dark:text-emerald-200">
									Shift Handover Snapshot
								</div>
								<div className="text-xs text-emerald-800/80 dark:text-emerald-300/80">
									Pending Routes: {(stats as any)?.pendingRoutesCount ?? 0} • Pending Approvals: {pendingApprovals.length} • Exceptions: {exceptions.length}
								</div>
							</div>
							<Button
								type="button"
								size="sm"
								onClick={openShiftHandoverWhatsApp}
								className="gap-1.5 bg-green-600 text-white hover:bg-green-700 text-xs"
							>
								<MessageCircleIcon className="h-3.5 w-3.5" />
								Send Shift Handover (WA)
							</Button>
						</CardContent>
					</Card>

					{/* Action Queue approvals */}
					<Card className="shadow-sm">
						<CardHeader className="flex flex-row items-center justify-between border-b pb-3">
							<div>
								<CardTitle className="flex items-center gap-1.5 font-bold text-sm">
									<FileCheckIcon className="h-4.5 w-4.5 text-blue-500" />
									{t("actionApprovalsInbox")}
								</CardTitle>
								<CardDescription className="text-xs">
									{t("actionApprovalsInboxSub")}
								</CardDescription>
							</div>
							<div className="flex items-center gap-1.5">
								{pendingApprovals.length > 1 && (
									<Button
										size="sm"
										variant="outline"
										disabled={reviewApprovalMutation.isPending}
										onClick={handleBulkApproveAll}
										className="h-8 border-emerald-500/40 bg-emerald-50 text-emerald-700 text-xs hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300"
									>
										<CheckCircle2Icon className="mr-1 h-3.5 w-3.5" />
										Approve All ({pendingApprovals.length})
									</Button>
								)}
								<Button size="sm" variant="ghost" asChild>
									<Link
										href="/manager/approvals"
										className="flex items-center font-semibold text-blue-600 text-xs"
									>
										{t("goToInbox")}{" "}
										<ChevronRightIcon className="ml-0.5 h-4 w-4" />
									</Link>
								</Button>
							</div>
						</CardHeader>
						<CardContent className="p-0">
							{pendingApprovals.length > 0 ? (
								<div className="divide-y">
									{pendingApprovals.slice(0, 3).map((app) => (
										<div
											key={app.id}
											className="flex flex-col items-start justify-between gap-3 p-4 sm:flex-row sm:items-center"
										>
											<div>
												<div className="flex items-center gap-2">
													<Badge className="border border-amber-200 bg-amber-50 font-bold text-[10px] text-amber-700 capitalize tracking-wide dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400">
														{app.reference_type}
													</Badge>
													<span className="font-bold text-foreground text-xs">
														{t("requestId", { id: app.reference_id })}
													</span>
												</div>
												<p className="mt-1 text-muted-foreground text-xs">
													{t("requestedByStaff", { id: app.requested_by })}
												</p>
											</div>
											<div className="flex w-full gap-2 sm:w-auto">
												<Button
													size="sm"
													variant="outline"
													onClick={() => handleAction(app.id, "rejected")}
													disabled={reviewApprovalMutation.isPending}
													className="h-7 flex-1 border-red-200 text-[11px] text-red-600 hover:bg-red-50 sm:flex-initial"
												>
													{t("reject")}
												</Button>
												<Button
													size="sm"
													onClick={() => handleAction(app.id, "approved")}
													disabled={reviewApprovalMutation.isPending}
													className="h-7 flex-1 bg-blue-600 text-[11px] hover:bg-blue-700 sm:flex-initial"
												>
													{t("approve")}
												</Button>
											</div>
										</div>
									))}
								</div>
							) : (
								<div className="py-10 text-center text-slate-400 text-xs">
									<CheckCircle2Icon className="mx-auto mb-2 h-8 w-8 text-green-500" />
									{t("noPendingApprovals")}
								</div>
							)}
						</CardContent>
					</Card>

					{/* Team Members Status */}
					<Card className="shadow-sm">
						<CardHeader className="flex flex-row items-center justify-between border-b pb-3">
							<div>
								<CardTitle className="flex items-center gap-1.5 font-bold text-sm">
									<UsersIcon className="h-4.5 w-4.5 text-blue-500" />
									{t("teamStatusOverview")}
								</CardTitle>
								<CardDescription className="text-xs">
									{t("teamStatusOverviewSub")}
								</CardDescription>
							</div>
							<Button size="sm" variant="ghost" asChild>
								<Link
									href="/manager/team"
									className="flex items-center font-semibold text-blue-600 text-xs"
								>
									{t("fullTeam")}{" "}
									<ChevronRightIcon className="ml-0.5 h-4 w-4" />
								</Link>
							</Button>
						</CardHeader>
						<CardContent className="p-0">
							<div className="overflow-x-auto">
								<table className="w-full text-left text-xs">
									<thead>
										<tr className="border-b bg-muted/40 text-muted-foreground">
											<th className="p-3 font-semibold">{t("nameCol")}</th>
											<th className="p-3 font-semibold">
												{t("systemRoleCol")}
											</th>
											<th className="p-3 font-semibold">
												{t("workloadProfileCol")}
											</th>
											<th className="p-3 text-right font-semibold">
												{t("detailsCol")}
											</th>
										</tr>
									</thead>
									<tbody className="divide-y divide-border">
										{employees.slice(0, 5).map((emp) => {
											const wl = workload.find((w) => w.id === emp.id) || {
												assigned: 0,
												overdue: 0,
											};
											return (
												<tr key={emp.id} className="hover:bg-muted/40 transition-colors">
													<td className="p-3 font-bold text-foreground">
														{emp.name}
													</td>
													<td className="p-3 font-medium text-muted-foreground capitalize">
														{emp.role}
													</td>
													<td className="p-3">
														<span className="font-bold text-[11px] text-blue-600 dark:text-blue-400">
															{t("tasksCount", { count: wl.assigned })}
														</span>
														{wl.overdue > 0 && (
															<span className="ml-2 font-semibold text-[10px] text-red-600 dark:text-red-400">
																{t("overdueTasksCount", { count: wl.overdue })}
															</span>
														)}
													</td>
													<td className="p-3 text-right">
														<Button size="sm" variant="ghost" asChild>
															<Link href={`/manager/team?detail=${emp.id}`}>
																{t("detailsCol")}
															</Link>
														</Button>
													</td>
												</tr>
											);
										})}
									</tbody>
								</table>
							</div>
						</CardContent>
					</Card>
				</div>

				{/* Right column exceptions & logs */}
				<div className="space-y-6">
					{/* Exceptions Center */}
					<Card className="border-l-4 border-l-red-500 shadow-sm">
						<CardHeader className="border-b pb-3">
							<CardTitle className="flex items-center gap-1.5 font-bold text-red-600 text-sm">
								<AlertTriangleIcon className="h-4.5 w-4.5" />
								{t("urgentExceptionsCenter")}
							</CardTitle>
							<CardDescription className="text-xs">
								{t("urgentExceptionsCenterSub")}
							</CardDescription>
						</CardHeader>
						<CardContent className="p-0">
							{exceptions.length > 0 ? (
								<div className="divide-y">
									{exceptions.slice(0, 3).map((ex) => (
										<div key={ex.id} className="flex items-start gap-2.5 p-3">
											<AlertTriangleIcon className="mt-0.5 h-4 w-4 flex-shrink-0 text-red-500" />
											<div>
												<p className="font-bold text-foreground text-xs">
													{ex.title}
												</p>
												<p className="mt-0.5 text-[10px] text-muted-foreground">
													{ex.description}
												</p>
												<Badge className="mt-1 border border-red-200 bg-red-50 font-semibold text-[9px] text-red-700 uppercase dark:border-red-800 dark:bg-red-950/40 dark:text-red-400">
													{ex.severity}
												</Badge>
											</div>
										</div>
									))}
								</div>
							) : (
								<div className="py-8 text-center text-slate-400 text-xs">
									{t("allSystemsNormal")}
								</div>
							)}
						</CardContent>
					</Card>

					{/* Activity log */}
					<Card className="shadow-sm">
						<CardHeader className="border-b pb-3">
							<CardTitle className="flex items-center gap-1.5 font-bold text-sm">
								<HistoryIcon className="h-4.5 w-4.5 text-blue-500" />
								{t("liveTeamTimeline")}
							</CardTitle>
							<CardDescription className="text-xs">
								{t("liveTeamTimelineSub")}
							</CardDescription>
						</CardHeader>
						<CardContent className="h-[240px] space-y-3 overflow-y-auto p-4">
							{activity.slice(0, 5).map((act) => (
								<div
									key={act.id}
									className="border-border border-l-2 pb-1 pl-3"
								>
									<span className="block font-bold text-[10px] text-blue-600 dark:text-blue-400">
										{act.action}
									</span>
									<span className="mt-0.5 block text-foreground text-xs">
										{t("entityId", {
											type: act.entity_type,
											id: act.entity_id,
										})}
									</span>
									<span className="mt-0.5 block text-[9px] text-muted-foreground">
										{new Date(act.created_at || "").toLocaleString()}
									</span>
								</div>
							))}
							{activity.length === 0 && (
								<div className="py-8 text-center text-muted-foreground text-xs">
									{t("noTeamActivityLogged")}
								</div>
							)}
						</CardContent>
					</Card>
				</div>
			</div>
			</div>
		</PageTransition>
	);
}
