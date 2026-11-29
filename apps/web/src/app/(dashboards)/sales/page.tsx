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
	ArrowRightIcon,
	ClipboardListIcon,
	ReceiptTextIcon,
	SearchIcon,
	ShoppingCart,
	Sparkles,
	UsersIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale } from "next-intl";
import { useState } from "react";
import { WarehouseOffersModal } from "@/components/pos/warehouse-offers-modal";
import {
	AnimatedCard,
	motion,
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

export default function SalesDashboard() {
	const trpc = useTRPC();
	const locale = useLocale();
	const router = useRouter();
	const [offersModalOpen, setOffersModalOpen] = useState(false);
	const { data: summary } = trpc.orders.getDashboardSummary.useQuery(undefined, {
		staleTime: 30 * 1000,
		refetchOnMount: true,
	});
	const { data: dailyOffersData } = trpc.discounts.listDailyOffers.useQuery(
		{ status: "active" },
		{ staleTime: 300000, },
	);
	const activeOffersCount = dailyOffersData?.length || 0;

	const recentOrders = summary?.recentOrders || [];
	const dailyGoal = summary?.dailyGoal ?? 50000;
	const todaySales = summary?.todaySales ?? 0;
	const progress = summary?.progress ?? 0;

	// Multi-Language Translation Dictionary
	const t = {
		title: locale === "hi" ? "बिक्री डैशबोर्ड" : "Sales Dashboard",
		subtitle:
			locale === "hi"
				? "आपका स्वागत है। नई बिक्री शुरू करें या हाल के ऑर्डर प्रबंधित करें।"
				: "Welcome back. Start a new sale or manage recent orders.",
		lookupOrder: locale === "hi" ? "ऑर्डर खोजें" : "Lookup Order",
		openPos: locale === "hi" ? "पीओएस खोलें" : "Open POS",

		posTitle: locale === "hi" ? "बिक्री केंद्र (POS)" : "Point of Sale",
		posDesc:
			locale === "hi" ? "नए लेनदेन की प्रक्रिया करें" : "Process new transactions",

		ordersTitle: locale === "hi" ? "आदेश (Orders)" : "Orders",
		ordersDesc: locale === "hi" ? "पिछली रसीदें देखें" : "View past receipts",

		customersTitle: locale === "hi" ? "ग्राहक" : "Customers",
		customersDesc:
			locale === "hi"
				? "वफादारी और प्रोफाइल प्रबंधित करें"
				: "Manage loyalty and profiles",

		tillTitle: locale === "hi" ? "दैनिक गल्ला (Till)" : "Daily Till",
		tillDesc: locale === "hi" ? "कैश दराज संचालन" : "Cash drawer operations",

		recentSalesTitle: locale === "hi" ? "हाल की बिक्री" : "Recent Sales",
		recentSalesDesc:
			locale === "hi" ? "संसाधित नवीनतम लेनदेन" : "Latest transactions processed",
		viewAll: locale === "hi" ? "सभी देखें" : "View All",
		noSales:
			locale === "hi" ? "कोई हाल की बिक्री नहीं मिली।" : "No recent sales found.",

		dailyGoalTitle: locale === "hi" ? "दैनिक लक्ष्य" : "Daily Goal",
		dailyGoalDesc:
			locale === "hi"
				? "आज के लिए अपने बिक्री लक्ष्य को ट्रैक करें"
				: "Track your sales target for today",
		todaySalesPrefix: locale === "hi" ? "आज की बिक्री:" : "Today's Sales:",
		orderIdLabel: locale === "hi" ? "ऑर्डर" : "Order",
		customerLabel: locale === "hi" ? "ग्राहक" : "Customer",
		walkInLabel: locale === "hi" ? "वॉक-इन ग्राहक" : "Walk-in Customer",
	};

	return (
		<PageTransition className="container grid min-w-0 flex-1 items-start gap-4 sm:gap-6">
			{/* Mobile-First Dedicated Layout */}
			<div className="space-y-4 md:hidden">
				<MobileHeader
					title={t.title}
					subtitle={t.subtitle}
					icon={ShoppingCart}
					actions={
						<>
							<Button
								size="icon"
								variant="outline"
								onClick={() => setOffersModalOpen(true)}
								className="h-9 w-9 border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300"
								aria-label="Offers"
							>
								<Sparkles className="h-4 w-4 text-amber-500" />
							</Button>
							<Button size="sm" className="h-9 px-2.5 text-xs" asChild>
								<Link href="/sales/pos">
									<ShoppingCart className="mr-1 h-4 w-4" /> POS
								</Link>
							</Button>
						</>
					}
				/>

				<MobileSection title={t.dailyGoalTitle}>
					<MobileMetricGrid cols={2}>
						<MobileMetricTile
							label={t.todaySalesPrefix.replace(":", "")}
							value={formatCurrency(todaySales, locale)}
							subtext={`Goal: ${formatCurrency(dailyGoal, locale)}`}
							icon={ShoppingCart}
							tone="emerald"
							href="/sales/orders"
						/>
						<MobileMetricTile
							label="Target Progress"
							value={`${progress}%`}
							subtext="Daily achievement"
							icon={Sparkles}
							tone="amber"
							href="/sales/targets"
						/>
					</MobileMetricGrid>
				</MobileSection>

				<MobileSection title="Quick Actions">
					<MobileQuickActionGrid>
						<MobileQuickAction
							label={t.posTitle}
							description={t.posDesc}
							icon={ShoppingCart}
							tone="blue"
							href="/sales/pos"
						/>
						<MobileQuickAction
							label={t.ordersTitle}
							description={t.ordersDesc}
							icon={ClipboardListIcon}
							tone="purple"
							href="/sales/orders"
						/>
						<MobileQuickAction
							label={t.customersTitle}
							description={t.customersDesc}
							icon={UsersIcon}
							tone="emerald"
							href="/sales/customers"
						/>
						<MobileQuickAction
							label={t.tillTitle}
							description={t.tillDesc}
							icon={ReceiptTextIcon}
							tone="amber"
							href="/sales/cashbook"
						/>
					</MobileQuickActionGrid>
				</MobileSection>

				<MobileSection
					title={t.recentSalesTitle}
					actionLabel={t.viewAll}
					actionHref="/sales/orders"
				>
					<MobileCompactList emptyText={t.noSales}>
						{recentOrders.slice(0, 5).map((ord: any) => (
							<MobileListRow
								key={ord.id}
								title={ord.customerName || t.walkInLabel}
								subtitle={`${t.orderIdLabel} #${ord.id} • ${ord.status}`}
								rightPrimary={formatCurrency(Number(ord.total || 0), locale)}
								href={`/sales/orders/${ord.id}`}
							/>
						))}
					</MobileCompactList>
				</MobileSection>
			</div>

			{/* Desktop Layout (Preserved Intact) */}
			<div className="hidden md:grid md:gap-6">
			<div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center sm:gap-4">
				<div className="flex flex-col gap-1">
					<h1 className="font-bold text-foreground text-xl tracking-tight sm:text-2xl">
						{t.title}
					</h1>
					<p className="text-muted-foreground text-xs sm:text-sm">
						{t.subtitle}
					</p>
				</div>
				<div className="flex flex-wrap items-center gap-1 sm:gap-2">
					<Button
						variant="outline"
						onClick={() => setOffersModalOpen(true)}
						className="border-amber-500/50 bg-amber-500/10 font-bold text-amber-800 text-xs shadow-2xs hover:bg-amber-500/20 sm:text-sm dark:bg-amber-950/40 dark:text-amber-300"
					>
						<Sparkles className="mr-1.5 h-4 w-4 animate-pulse text-amber-500" />
						{locale === "hi" ? "दैनिक ऑफ़र & छूट" : "Warehouse Offers"}
						{activeOffersCount > 0 && (
							<span className="ml-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-600 px-1 font-black text-[10px] text-white">
								{activeOffersCount}
							</span>
						)}
					</Button>
					<Button variant="outline" className="text-xs shadow-sm sm:text-sm">
						<SearchIcon className="mr-2 h-4 w-4" /> {t.lookupOrder}
					</Button>
					<Button className="text-xs shadow-sm sm:text-sm" asChild>
						<Link href="/sales/pos">
							<ShoppingCart className="mr-2 h-4 w-4" /> {t.openPos}
						</Link>
					</Button>
				</div>
			</div>

			<StaggerList
				className="grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4"
				slow
			>
				<StaggerItem>
					<AnimatedCard>
						<Card
							className="group cursor-pointer border-border/50 bg-card/80 shadow-sm backdrop-blur-xl transition-all hover:shadow-md"
							onClick={() => (window.location.href = "/sales/pos")}
						>
							<CardContent className="p-4 sm:p-6">
								<div className="flex flex-col items-center gap-1 text-center sm:gap-2">
									<div className="mb-1 flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 transition-transform group-hover:scale-110 sm:mb-2 sm:h-12 sm:w-12">
										<ShoppingCart className="h-6 w-6 text-primary" />
									</div>
									<h3 className="font-semibold text-base sm:text-lg">
										{t.posTitle}
									</h3>
									<p className="text-muted-foreground text-xs">{t.posDesc}</p>
								</div>
							</CardContent>
						</Card>
					</AnimatedCard>
				</StaggerItem>

				<StaggerItem>
					<AnimatedCard>
						<Card
							className="group cursor-pointer border-border/50 bg-card/80 shadow-sm backdrop-blur-xl transition-all hover:shadow-md"
							onClick={() => (window.location.href = "/sales/orders")}
						>
							<CardContent className="p-6">
								<div className="flex flex-col items-center gap-2 text-center">
									<div className="mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-blue-500/10 transition-transform group-hover:scale-110">
										<ReceiptTextIcon className="h-6 w-6 text-blue-500" />
									</div>
									<h3 className="font-semibold text-lg">{t.ordersTitle}</h3>
									<p className="text-muted-foreground text-xs">
										{t.ordersDesc}
									</p>
								</div>
							</CardContent>
						</Card>
					</AnimatedCard>
				</StaggerItem>

				<StaggerItem>
					<AnimatedCard>
						<Card
							className="group cursor-pointer border-border/50 bg-card/80 shadow-sm backdrop-blur-xl transition-all hover:shadow-md"
							onClick={() => (window.location.href = "/sales/customers")}
						>
							<CardContent className="p-6">
								<div className="flex flex-col items-center gap-2 text-center">
									<div className="mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-orange-500/10 transition-transform group-hover:scale-110">
										<UsersIcon className="h-6 w-6 text-orange-500" />
									</div>
									<h3 className="font-semibold text-lg">{t.customersTitle}</h3>
									<p className="text-muted-foreground text-xs">
										{t.customersDesc}
									</p>
								</div>
							</CardContent>
						</Card>
					</AnimatedCard>
				</StaggerItem>

				<StaggerItem>
					<AnimatedCard>
						<Card
							className="group cursor-pointer border-border/50 bg-card/80 shadow-sm backdrop-blur-xl transition-all hover:shadow-md"
							onClick={() => (window.location.href = "/sales/orders/review")}
						>
							<CardContent className="p-6">
								<div className="flex flex-col items-center gap-2 text-center">
									<div className="mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/10 transition-transform group-hover:scale-110">
										<ClipboardListIcon className="h-6 w-6 text-emerald-500" />
									</div>
									<h3 className="font-semibold text-lg">
										{t.customerOrdersTitle || "Customer Orders"}
									</h3>
									<p className="text-muted-foreground text-xs">
										{t.customerOrdersDesc || "Review and price incoming orders"}
									</p>
								</div>
							</CardContent>
						</Card>
					</AnimatedCard>
				</StaggerItem>
			</StaggerList>

			<div className="mt-3 grid gap-4 sm:mt-4 sm:gap-6 md:grid-cols-2">
				<motion.div
					initial={{ opacity: 0, y: 20 }}
					animate={{ opacity: 1, y: 0 }}
					transition={{ duration: 0.5, delay: 0.3 }}
				>
					<Card className="border-border/50 bg-card/50 shadow-sm">
						<CardHeader className="flex flex-row items-center justify-between pb-1 sm:pb-2">
							<div className="space-y-0.5">
								<CardTitle className="text-base sm:text-lg">
									{t.recentSalesTitle}
								</CardTitle>
								<CardDescription className="text-xs sm:text-sm">
									{t.recentSalesDesc}
								</CardDescription>
							</div>
							<Button variant="ghost" size="sm" asChild>
								<Link href="/sales/orders">
									{t.viewAll} <ArrowRightIcon className="ml-2 h-4 w-4" />
								</Link>
							</Button>
						</CardHeader>
						<CardContent className="pt-1 sm:pt-2">
							<div className="flex max-h-[360px] flex-col gap-3 overflow-y-auto pr-1 sm:gap-4">
								{recentOrders.length > 0 ? (
									recentOrders.map((order) => (
										<Link
											key={order.id}
											href={`/sales/orders/${order.id}`}
											className="flex items-center justify-between rounded-md border-border/50 border-b px-1 pb-1.5 transition-colors hover:bg-muted/40 last:border-0 last:pb-0 sm:pb-2"
										>
											<div>
												<p className="font-medium text-xs sm:text-sm">
													{t.orderIdLabel} #{order.id}
												</p>
												<p className="text-muted-foreground text-xs">
													{order.customer?.name || t.walkInLabel}
												</p>
											</div>
											<div className="text-right">
												<p className="font-bold text-xs sm:text-sm">
													{formatCurrency(Number(order.total_amount), locale)}
												</p>
												<p className="text-emerald-600 text-xs capitalize">
													{order.status}
												</p>
											</div>
										</Link>
									))
								) : (
									<div className="flex h-[120px] items-center justify-center text-muted-foreground text-xs sm:h-[150px] sm:text-sm">
										{t.noSales}
									</div>
								)}
							</div>
						</CardContent>
					</Card>
				</motion.div>

				<motion.div
					initial={{ opacity: 0, y: 20 }}
					animate={{ opacity: 1, y: 0 }}
					transition={{ duration: 0.5, delay: 0.4 }}
				>
					<Card className="border-border/50 bg-card/50 shadow-sm">
						<CardHeader>
							<CardTitle className="text-base sm:text-lg">
								{t.dailyGoalTitle}
							</CardTitle>
							<CardDescription className="text-xs sm:text-sm">
								{t.dailyGoalDesc}
							</CardDescription>
						</CardHeader>
						<CardContent>
							<div className="flex h-[180px] flex-col items-center justify-center gap-3 text-center sm:h-[200px] sm:gap-4">
								<div className="relative flex h-24 w-24 items-center justify-center sm:h-32 sm:w-32">
									<svg
										className="absolute inset-0 h-full w-full -rotate-90 transform"
										viewBox="0 0 100 100"
									>
										<circle
											className="stroke-current text-primary/20"
											strokeWidth="8"
											cx="50"
											cy="50"
											r="40"
											fill="transparent"
										/>
										<circle
											className="stroke-current text-primary transition-all duration-1000 ease-out"
											strokeWidth="8"
											strokeLinecap="round"
											cx="50"
											cy="50"
											r="40"
											fill="transparent"
											strokeDasharray="251.2"
											strokeDashoffset={
												251.2 * (1 - Math.min(progress, 100) / 100)
											}
										/>
									</svg>
									<span className="relative font-bold text-foreground text-xl sm:text-2xl">
										{progress}%
									</span>
								</div>
								<p className="text-muted-foreground text-xs sm:text-sm">
									{t.todaySalesPrefix} {formatCurrency(todaySales, locale)} /{" "}
									{formatCurrency(dailyGoal, locale)}
								</p>
							</div>
						</CardContent>
					</Card>
				</motion.div>
			</div>
			</div>
			<WarehouseOffersModal
				open={offersModalOpen}
				onOpenChange={setOffersModalOpen}
				onAddToCart={() => router.push("/sales/pos")}
			/>
		</PageTransition>
	);
}
