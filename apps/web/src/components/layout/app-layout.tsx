"use client";

import { Button } from "@evaluna/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@evaluna/ui/components/dropdown-menu";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@evaluna/ui/components/tooltip";
import { AnimatePresence, motion } from "framer-motion";
import {
	BellIcon,
	Box,
	Briefcase,
	Building2Icon,
	CheckSquare,
	ChevronLeft,
	ChevronRight,
	Clock,
	FileText,
	GlobeIcon,
	LayoutDashboard,
	Loader2,
	LogOut,
	type LucideIcon,
	Map,
	MenuIcon,
	Package,
	Package2Icon,
	RefreshCwIcon,
	Search,
	Settings,
	User as UserIcon,
	WifiOffIcon,
	XIcon,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { logout } from "@/app/(auth)/login/actions";
import { ChatWidget } from "@/components/chat/ChatWidget";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { NetworkStatusBanner } from "@/components/NetworkStatusBanner";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { CustomerCartHeaderButton } from "@/components/layout/CustomerCartHeaderButton";
import { LogoutModal } from "@/components/shared/logout-modal";
import { ProfileModal } from "@/components/shared/profile-modal";
import { Badge } from "@/components/ui/badge";
import { useSession } from "@/hooks/use-session";
import { BranchProvider, useBranch } from "@/lib/branch-context";
import { trpc } from "@/lib/trpc/client";

export interface NavItem {
	href: string;
	labelKey: string;
	icon: LucideIcon;
	badge?: string | number;
}

const ROLE_CONFIG: Record<
	string,
	{ label: string; color: string; bg: string }
> = {
	admin: {
		label: "Admin",
		color: "text-purple-700 dark:text-purple-300",
		bg: "bg-purple-100 dark:bg-purple-900/40",
	},
	marketing: {
		label: "Marketing Manager",
		color: "text-pink-700 dark:text-pink-300",
		bg: "bg-pink-100 dark:bg-pink-900/40",
	},
	manager: {
		label: "Manager",
		color: "text-blue-700 dark:text-blue-300",
		bg: "bg-blue-100 dark:bg-blue-900/40",
	},
	warehouse: {
		label: "Warehouse Manager",
		color: "text-amber-700 dark:text-amber-300",
		bg: "bg-amber-100 dark:bg-amber-900/40",
	},
	warehouse_manager: {
		label: "Warehouse Manager",
		color: "text-amber-700 dark:text-amber-300",
		bg: "bg-amber-100 dark:bg-amber-900/40",
	},
	sales: {
		label: "Salesperson",
		color: "text-green-700 dark:text-green-300",
		bg: "bg-green-100 dark:bg-green-900/40",
	},
	biller: {
		label: "Biller",
		color: "text-orange-700 dark:text-orange-300",
		bg: "bg-orange-100 dark:bg-orange-900/40",
	},
	auditor: {
		label: "Auditor",
		color: "text-rose-700 dark:text-rose-300",
		bg: "bg-rose-100 dark:bg-rose-900/40",
	},
	picker: {
		label: "Picker",
		color: "text-cyan-700 dark:text-cyan-300",
		bg: "bg-cyan-100 dark:bg-cyan-900/40",
	},
	packer: {
		label: "Packer",
		color: "text-amber-700 dark:text-amber-300",
		bg: "bg-amber-100 dark:bg-amber-900/40",
	},
	loader: {
		label: "Loader",
		color: "text-blue-700 dark:text-blue-300",
		bg: "bg-blue-100 dark:bg-blue-900/40",
	},
	driver: {
		label: "Driver",
		color: "text-emerald-700 dark:text-emerald-300",
		bg: "bg-emerald-100 dark:bg-emerald-900/40",
	},
	customer: {
		label: "Customer",
		color: "text-emerald-700 dark:text-emerald-300",
		bg: "bg-emerald-100 dark:bg-emerald-900/40",
	},
	putter: {
		label: "Putter",
		color: "text-teal-700 dark:text-teal-300",
		bg: "bg-teal-100 dark:bg-teal-900/40",
	},
	procurement: {
		label: "Procurement",
		color: "text-indigo-700 dark:text-indigo-300",
		bg: "bg-indigo-100 dark:bg-indigo-900/40",
	},
	finance: {
		label: "Finance",
		color: "text-emerald-700 dark:text-emerald-300",
		bg: "bg-emerald-100 dark:bg-emerald-900/40",
	},
	hr: {
		label: "HR",
		color: "text-violet-700 dark:text-violet-300",
		bg: "bg-violet-100 dark:bg-violet-900/40",
	},
	inventory: {
		label: "Inventory",
		color: "text-sky-700 dark:text-sky-300",
		bg: "bg-sky-100 dark:bg-sky-900/40",
	},
	"route-manager": {
		label: "Route Manager",
		color: "text-indigo-700 dark:text-indigo-300",
		bg: "bg-indigo-100 dark:bg-indigo-900/40",
	},
	route_manager: {
		label: "Route Manager",
		color: "text-indigo-700 dark:text-indigo-300",
		bg: "bg-indigo-100 dark:bg-indigo-900/40",
	},
	superadmin: {
		label: "Super Admin",
		color: "text-purple-700 dark:text-purple-300",
		bg: "bg-purple-100 dark:bg-purple-900/40",
	},
	supplier: {
		label: "Supplier",
		color: "text-orange-700 dark:text-orange-300",
		bg: "bg-orange-100 dark:bg-orange-900/40",
	},
};

function BranchSwitcher({ isSuperadmin }: { isSuperadmin: boolean }) {
	const { activeBranchId, setActiveBranchId } = useBranch();
	const { data: branchesList } = trpc.branches.list.useQuery(undefined, {
		staleTime: 30 * 60 * 1000, // 30 minutes - branches rarely change
		refetchOnWindowFocus: false,
		refetchOnMount: false,
	});

	const branchName = activeBranchId
		? branchesList?.find((b: any) => b.id === activeBranchId)?.name || "Branch"
		: "All Branches";

	if (!isSuperadmin) {
		return (
			<Button
				variant="outline"
				size="sm"
				className="pointer-events-none h-9 gap-2 rounded-full border-border/50 bg-background/50 px-3 font-medium text-xs shadow-sm backdrop-blur-sm"
			>
				<Building2Icon className="h-4 w-4 text-muted-foreground" />
				<span className="hidden max-w-[120px] truncate sm:inline-block">
					{branchName}
				</span>
			</Button>
		);
	}

	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button
					variant="outline"
					size="sm"
					className="h-9 gap-2 rounded-full border-border/50 bg-background/50 px-3 font-medium text-xs shadow-sm backdrop-blur-sm transition-all hover:bg-accent/50"
				>
					<Building2Icon className="h-4 w-4 text-muted-foreground" />
					<span className="hidden max-w-[120px] truncate sm:inline-block">
						{branchName}
					</span>
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent
				align="end"
				className="w-[200px] rounded-xl border-border/50 shadow-xl"
			>
				<DropdownMenuLabel className="font-normal text-muted-foreground text-xs uppercase tracking-wider">
					Switch Branch
				</DropdownMenuLabel>
				<DropdownMenuSeparator />
				<DropdownMenuItem
					onClick={() => setActiveBranchId(null)}
					className="cursor-pointer rounded-md transition-colors focus:bg-primary/10 focus:text-primary"
				>
					<GlobeIcon className="mr-2 h-4 w-4 opacity-70" /> All Branches
				</DropdownMenuItem>
				{branchesList?.map((branch: any) => (
					<DropdownMenuItem
						key={branch.id}
						onClick={() => setActiveBranchId(branch.id)}
						className="cursor-pointer rounded-md transition-colors focus:bg-primary/10 focus:text-primary"
					>
						<Building2Icon className="mr-2 h-4 w-4 opacity-70" />
						<span className="truncate">
							{branch.name} {branch.is_headquarters ? "(HQ)" : ""}
						</span>
					</DropdownMenuItem>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

export function AppLayout({
	children,
	navItems,
	namespace = "nav",
	role,
}: {
	children: React.ReactNode;
	navItems: NavItem[];
	namespace?: string;
	role?: string;
}) {
	const pathname = usePathname();
	const isPosPage = pathname === "/sales/pos" || pathname?.endsWith("/pos");
	const router = useRouter();
	const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
	const [isOffline, setIsOffline] = useState(false);
	const [isSyncing, setIsSyncing] = useState(false);
	const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
	const [isProfileOpen, setIsProfileOpen] = useState(false);
	const [isLogoutOpen, setIsLogoutOpen] = useState(false);
	const { session } = useSession();

	let t: unknown;
	try {
		t = useTranslations(namespace);
	} catch (_e) {
		t = undefined;
	}

	const { data: userProfile } = trpc.users.getMyProfile.useQuery(undefined, {
		staleTime: 30 * 60 * 1000, // 30 minutes
		refetchOnWindowFocus: false,
		refetchOnMount: false,
		enabled: !!session?.user,
	});

	const { data: statusData } = trpc.attendance.myStatus.useQuery(undefined, {
		enabled: !!session?.user,
	});
	const activeShift = statusData?.activeShift;

	const handleSync = async () => {
		if (isOffline) {
			toast.error("Cannot sync while offline");
			return;
		}
		setIsSyncing(true);
		try {
			const res = await fetch(
				`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/sync`,
				{ method: "POST" },
			);
			const data = await res.json();
			if (res.ok) {
				toast.success(`Sync complete. ${data.syncedCount} records synced.`);
			} else {
				toast.error(`Sync failed: ${data.error}`);
			}
		} catch (_err) {
			toast.error("Failed to connect to sync server");
		} finally {
			setIsSyncing(false);
		}
	};

	useEffect(() => {
		setIsOffline(!navigator.onLine);
		const handleOnline = () => setIsOffline(false);
		const handleOffline = () => setIsOffline(true);
		window.addEventListener("online", handleOnline);
		window.addEventListener("offline", handleOffline);
		return () => {
			window.removeEventListener("online", handleOnline);
			window.removeEventListener("offline", handleOffline);
		};
	}, []);

	const formatNavLabel = (key: string) => {
		try {
			const translator = t as any;
			if (
				translator &&
				typeof translator === "function" &&
				(typeof translator.has !== "function" || translator.has(key))
			) {
				const translated = translator(key);
				if (
					translated &&
					typeof translated === "string" &&
					!translated.startsWith("nav.")
				) {
					return translated;
				}
			}
		} catch (_e) {}
		if (key === "productsPlaceOrder") return "Products / Place Order";
		if (key === "customerProfile") return "Customer Profile";
		if (key.includes(" ")) return key;
		return key
			.replace(/([A-Z])/g, " $1")
			.replace(/^./, (str) => str.toUpperCase())
			.trim();
	};

	const formatShortNavLabel = (key: string) => {
		const full = formatNavLabel(key);
		if (
			key === "vanStockPicking" ||
			key === "vanStockPacking" ||
			full === "Van Stock Picking" ||
			full === "Van Stock Packing" ||
			full.includes("Van Stock")
		)
			return "Van Stock";
		if (
			key === "pendingPicks" ||
			key === "pendingPacking" ||
			full === "Pending Picks" ||
			full === "Pending Packing"
		)
			return "Pending";
		if (key === "activePicks" || full === "Active Picks") return "Active";
		if (
			key === "packingHistory" ||
			full === "Packing History" ||
			full.includes("History")
		)
			return "History";
		if (key === "completedPicks" || full === "Completed Picks")
			return "Completed";
		if (key === "productsPlaceOrder" || full === "Products / Place Order")
			return "Products";
		if (key === "customerProfile" || full === "Customer Profile")
			return "Profile";
		if (key === "warehouseStock" || full === "Warehouse Stock")
			return "Stock";
		if (key === "pointOfSale" || full === "Point Of Sale") return "POS";
		if (key === "vanStockPlanning" || full === "Van Stock Planning")
			return "Van Stock";
		if (key === "vanVerification" || full.includes("Verification"))
			return "Verify";
		if (key === "dispatchApproval" || full.includes("Dispatch"))
			return "Dispatch";
		if (key === "routeNavigation" || full === "Route Navigation")
			return "Route";
		if (key === "liveDelivery" || full.includes("Delivery"))
			return "Delivery";
		if (key === "scanPackage" || full.includes("Scan"))
			return "Scanner";
		if (key === "purchaseOrders" || full === "Purchase Orders")
			return "Orders";
		if (key === "purchaseRequests" || full === "Purchase Requests")
			return "Requests";
		if (key === "receivingQueue" || full.includes("Receiving"))
			return "Receiving";
		if (key === "putAwayTasks" || full.includes("Put-Away") || full.includes("Put Away"))
			return "Put-Away";
		if (full.length > 11) {
			return full.slice(0, 10) + "…";
		}
		return full;
	};

	const isNavItemActive = (itemHref: string) => {
		if (pathname === itemHref) return true;
		if (itemHref === "/") return false;
		if (!pathname.startsWith(`${itemHref}/`)) return false;
		// If another more specific nav item matches this pathname, don't mark the parent root active
		const hasMoreSpecificItem = navItems.some(
			(other) =>
				other.href !== itemHref &&
				other.href.startsWith(`${itemHref}/`) &&
				(pathname === other.href || pathname.startsWith(`${other.href}/`)),
		);
		return !hasMoreSpecificItem;
	};

	const pageNames: Record<string, string> = Object.fromEntries(
		navItems.map((item) => [item.href, formatNavLabel(item.labelKey)]),
	);

	return (
		<div className="prevent-overflow flex h-screen h-[100dvh] w-full flex-col overflow-hidden bg-background selection:bg-primary/20">
			<NetworkStatusBanner />

			{/* Top Navbar */}
			<header className="sticky top-0 z-40 flex h-14 shrink-0 items-center gap-2 border-border/40 border-b bg-background/80 px-2.5 backdrop-blur-xl transition-all sm:px-4">
				<Link
					href="/"
					className="group flex shrink-0 items-center gap-2.5 md:w-[240px] transition-opacity hover:opacity-90 cursor-pointer"
					title="Go to Home"
				>
					<img
						src="/logo.jpg"
						alt="Evaluna"
						className="h-9 w-9 shrink-0 rounded-xl object-cover shadow-sm ring-1 ring-border/50 transition-transform group-hover:scale-105"
					/>
					<span className="hidden bg-gradient-to-r from-foreground to-foreground/70 bg-clip-text font-bold text-base text-transparent tracking-tight sm:text-lg md:inline-block">
						Evaluna
					</span>
					{role && ROLE_CONFIG[role] && (
						<span
							className={`hidden items-center rounded-full px-2 py-0.5 font-semibold text-[10px] uppercase tracking-wide md:inline-flex ${ROLE_CONFIG[role].bg} ${ROLE_CONFIG[role].color} ml-1`}
						>
							{ROLE_CONFIG[role].label}
						</span>
					)}
				</Link>

				<div className="hidden items-center gap-1 font-medium text-muted-foreground text-xs sm:text-sm md:flex">
					<span>/</span>
					<span className="text-foreground">
						{pageNames[pathname] || "Dashboard"}
					</span>
				</div>

				{isOffline && (
					<div className="hidden items-center gap-1.5 rounded-full bg-destructive/10 px-2.5 py-1 font-semibold text-destructive text-xs shadow-sm ring-1 ring-destructive/20 md:flex">
						<WifiOffIcon className="h-3.5 w-3.5" />
						Offline Mode
					</div>
				)}

				<div className="ml-auto flex items-center gap-1 sm:gap-2">
					{isOffline && (
						<div className="flex items-center rounded-full bg-destructive/10 p-1.5 text-destructive ring-1 ring-destructive/20 md:hidden">
							<WifiOffIcon className="h-4 w-4" />
						</div>
					)}

					{role !== "customer" && (
						<Button
							variant="outline"
							size="sm"
							onClick={handleSync}
							disabled={isOffline || isSyncing}
							className="hidden h-8 gap-1 rounded-full border-border/50 bg-background/50 font-medium text-xs shadow-sm transition-all hover:bg-accent/50 sm:h-9 sm:gap-2 md:flex"
						>
							<RefreshCwIcon
								className={`h-3.5 w-3.5 text-muted-foreground ${isSyncing ? "animate-spin text-primary" : ""}`}
							/>
							Sync
						</Button>
					)}

					<NotificationBell role={role} />

					{role === "customer" && <CustomerCartHeaderButton />}

					{role !== "customer" && (
						<Link href="/staff">
							<Button
								variant="ghost"
								size="sm"
								className={`hidden sm:flex ${activeShift ? "text-green-500" : "text-orange-500"}`}
							>
								<Clock className="mr-2 h-4 w-4" />
								{activeShift ? "Clocked In" : "Clocked Out"}
							</Button>
						</Link>
					)}

					{role !== "customer" && (
						<BranchSwitcher isSuperadmin={!!session?.user?.isSuperadmin} />
					)}

					<ThemeToggle />

					<div className="hidden md:block">
						<LocaleSwitcher />
					</div>

					{!session?.user ? (
						<div className="flex items-center gap-2">
							<Link
								href="/login"
								className="rounded-lg border border-border/80 bg-background/50 px-3 py-1.5 font-mono text-xs uppercase tracking-wider text-foreground hover:bg-accent hover:text-accent-foreground transition-colors shadow-2xs"
							>
								Sign In
							</Link>
							<Link
								href="/signup"
								className="hidden sm:inline-flex rounded-lg bg-primary px-3 py-1.5 font-mono text-xs uppercase tracking-wider text-primary-foreground hover:bg-primary/90 transition-colors shadow-2xs"
							>
								Register
							</Link>
						</div>
					) : (
						<DropdownMenu>
							<DropdownMenuTrigger asChild>
								<Button
									variant="ghost"
									size="icon"
									className="h-9 w-9 overflow-hidden rounded-full shadow-sm ring-1 ring-border/50 transition-all hover:ring-2 hover:ring-primary/20"
								>
									{userProfile?.image || session?.user?.image ? (
										<img
											src={userProfile?.image || session?.user?.image || ""}
											alt={
												userProfile?.name || session?.user?.name || "User Profile"
											}
											className="h-full w-full rounded-full object-cover"
										/>
									) : (
										<div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-primary">
											<UserIcon className="h-5 w-5" />
										</div>
									)}
								</Button>
							</DropdownMenuTrigger>
							<DropdownMenuContent
								align="end"
								className="w-56 rounded-xl border-border/50 shadow-xl"
							>
								<DropdownMenuLabel
									onClick={() => setIsProfileOpen(true)}
									className="cursor-pointer rounded-lg p-2 font-normal transition-colors hover:bg-slate-100 dark:hover:bg-slate-800/70"
								>
									<div className="flex items-center justify-between gap-2">
										<div className="flex flex-col space-y-1">
											<p className="font-semibold text-slate-900 text-sm leading-none dark:text-slate-100">
												{userProfile?.name || session?.user?.name || "My Account"}
											</p>
											<p className="text-muted-foreground text-xs leading-none">
												{userProfile?.email || session?.user?.email || ""}
											</p>
										</div>
										<Badge
											variant="outline"
											className="border-blue-200 font-semibold text-[10px] text-blue-600 dark:border-blue-800 dark:text-blue-400"
										>
											View
										</Badge>
									</div>
								</DropdownMenuLabel>
								<DropdownMenuSeparator />
								<DropdownMenuItem
									onClick={() => setIsProfileOpen(true)}
									className="flex cursor-pointer items-center gap-2 rounded-md font-medium text-blue-600 focus:bg-blue-50 dark:text-blue-400 dark:focus:bg-blue-950/50"
								>
									<UserIcon className="h-4 w-4 text-blue-600 dark:text-blue-400" />
									My Profile & Edit
								</DropdownMenuItem>
								<DropdownMenuSeparator />
								{session?.user?.isSuperadmin || role === "admin" ? (
									<>
										<DropdownMenuItem
											asChild
											className="cursor-pointer rounded-md focus:bg-accent/50"
										>
											<Link
												href={role === "admin" ? "/admin/settings" : "/settings"}
											>
												Settings
											</Link>
										</DropdownMenuItem>
										<DropdownMenuItem
											asChild
											className="cursor-pointer rounded-md focus:bg-accent/50"
										>
											<a
												href={`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/backup`}
												download
											>
												Download Local Backup
											</a>
										</DropdownMenuItem>
										<DropdownMenuSeparator />
									</>
								) : null}
								{role === "customer" ? (
									<>
										<DropdownMenuItem
											asChild
											className="cursor-pointer rounded-md focus:bg-accent/50"
										>
											<Link href="/customer/profile">My Customer Profile</Link>
										</DropdownMenuItem>
										<DropdownMenuItem
											asChild
											className="cursor-pointer rounded-md focus:bg-accent/50"
										>
											<Link href="/customer/orders">My Orders</Link>
										</DropdownMenuItem>
										<DropdownMenuItem
											asChild
											className="cursor-pointer rounded-md focus:bg-accent/50"
										>
											<Link href="/customer/payments">Payments & Wallet</Link>
										</DropdownMenuItem>
										<DropdownMenuSeparator />
									</>
								) : (
									<>
										<DropdownMenuItem
											asChild
											className="cursor-pointer rounded-md focus:bg-accent/50"
										>
											<Link href="/attendance">My Attendance</Link>
										</DropdownMenuItem>
										<DropdownMenuSeparator />
										<DropdownMenuItem
											asChild
											className="cursor-pointer rounded-md focus:bg-accent/50"
										>
											<Link href="/staff">Staff Portal</Link>
										</DropdownMenuItem>
										<DropdownMenuSeparator />
									</>
								)}
								<DropdownMenuItem
									onClick={() => setIsLogoutOpen(true)}
									className="cursor-pointer rounded-md text-destructive focus:bg-destructive/10 focus:text-destructive"
								>
									Logout
								</DropdownMenuItem>
							</DropdownMenuContent>
						</DropdownMenu>
					)}

					{/* Modals */}
					<ProfileModal open={isProfileOpen} onOpenChange={setIsProfileOpen} />
					<LogoutModal open={isLogoutOpen} onOpenChange={setIsLogoutOpen} />
				</div>
			</header>

			{/* Mobile drawer overlay */}
			<AnimatePresence>
				{mobileMenuOpen && (
					<motion.div
						initial={{ opacity: 0 }}
						animate={{ opacity: 1 }}
						exit={{ opacity: 0 }}
						className="fixed inset-0 z-50 flex md:hidden"
					>
						{/* Backdrop */}
						<div
							className="fixed inset-0 bg-background/80 backdrop-blur-sm"
							onClick={() => setMobileMenuOpen(false)}
						/>

						{/* Drawer Content */}
						<motion.nav
							initial={{ x: -300 }}
							animate={{ x: 0 }}
							exit={{ x: -300 }}
							transition={{ type: "spring", stiffness: 400, damping: 40 }}
							className="relative z-10 flex h-full w-[280px] max-w-[85vw] flex-col gap-2 overflow-y-auto border-border/40 border-r bg-background p-4 shadow-2xl"
						>
							<div className="mb-6 flex items-center justify-between px-2">
								<Link
									href="/"
									onClick={() => setMobileMenuOpen(false)}
									className="group flex items-center gap-3 transition-opacity hover:opacity-90"
									title="Go to Home"
								>
									<img
										src="/logo.jpg"
										alt="Evaluna"
										className="h-9 w-9 shrink-0 rounded-xl object-cover shadow-sm ring-1 ring-border/50 transition-transform group-hover:scale-105"
									/>
									<span className="font-bold text-lg tracking-tight">
										Evaluna
									</span>
									<Badge
										variant="secondary"
										className="bg-emerald-100 font-bold text-[10px] text-emerald-800 uppercase tracking-wider hover:bg-emerald-100/80"
									>
										{role
											? role.replace("_", " ")
											: session?.user?.role?.replace("_", " ") || "Salesperson"}
									</Badge>
								</Link>
								<Button
									variant="ghost"
									size="icon"
									onClick={() => setMobileMenuOpen(false)}
									className="h-8 w-8 rounded-full hover:bg-accent/50"
								>
									<XIcon className="h-4 w-4 text-muted-foreground" />
								</Button>
							</div>
							<div className="flex-1 space-y-1">
								{navItems.map((item, i) => {
									const { href, labelKey, icon: Icon, badge } = item;
									const isActive = isNavItemActive(href);
									return (
										<motion.div
											key={href}
											initial={{ opacity: 0, x: -20 }}
											animate={{ opacity: 1, x: 0 }}
											transition={{ delay: i * 0.03, duration: 0.3 }}
										>
											<Link
												href={href}
												onClick={(e) => {
													setMobileMenuOpen(false);
													router.push(href);
												}}
												className={`group flex cursor-pointer select-none items-center justify-between rounded-lg px-3 py-2.5 text-sm transition-all active:scale-[0.98] ${
													isActive
														? "bg-primary/10 font-medium text-primary"
														: "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
												}`}
											>
												<div className="flex items-center gap-3">
													<Icon
														className={`h-4 w-4 shrink-0 transition-colors ${isActive ? "text-primary" : "text-muted-foreground group-hover:text-foreground"}`}
													/>
													<span>{formatNavLabel(labelKey)}</span>
												</div>
												{badge !== undefined &&
													badge !== null &&
													badge !== 0 && (
														<span className="rounded-full bg-destructive/15 px-2 py-0.5 font-bold text-destructive text-xs">
															{badge}
														</span>
													)}
											</Link>
										</motion.div>
									);
								})}
							</div>
						</motion.nav>
					</motion.div>
				)}
			</AnimatePresence>

			<div className="flex flex-1 overflow-hidden">
				{/* Desktop Sidebar */}
				<motion.aside
					initial={false}
					animate={{ width: isSidebarCollapsed ? 64 : 200 }}
					transition={{ type: "spring", stiffness: 300, damping: 30 }}
					className="group relative z-10 hidden shrink-0 flex-col border-border/40 border-r bg-background/50 backdrop-blur-xl lg:flex"
				>
					<Button
						variant="outline"
						size="icon"
						onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
						className="absolute top-6 -right-3 z-20 h-6 w-6 rounded-full border border-border/50 bg-background opacity-0 shadow-sm transition-opacity group-hover:opacity-100"
					>
						{isSidebarCollapsed ? (
							<ChevronRight className="h-3 w-3 text-muted-foreground" />
						) : (
							<ChevronLeft className="h-3 w-3 text-muted-foreground" />
						)}
					</Button>

					<TooltipProvider delayDuration={0}>
						<div className="no-scrollbar flex flex-1 flex-col gap-1 overflow-y-auto overflow-x-hidden px-3 py-4">
							{navItems.map((item) => {
								const { href, labelKey, icon: Icon, badge } = item;
								const isActive = isNavItemActive(href);

								const NavLink = (
									<Link
										href={href}
										className={`group relative flex items-center gap-3 rounded-xl px-2.5 py-2 text-sm transition-all ${
											isActive
												? "bg-primary/10 font-medium text-primary"
												: "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
										}`}
									>
										{isActive && (
											<motion.div
												layoutId="active-nav-indicator"
												className="absolute top-1.5 bottom-1.5 left-0 w-1 rounded-r-full bg-primary"
												initial={{ opacity: 0 }}
												animate={{ opacity: 1 }}
												transition={{ duration: 0.2 }}
											/>
										)}
										<Icon
											className={`h-4 w-4 shrink-0 transition-colors ${isActive ? "text-primary" : "text-muted-foreground group-hover:text-foreground"}`}
										/>
										<AnimatePresence>
											{!isSidebarCollapsed && (
												<motion.span
													initial={{ opacity: 0, width: 0 }}
													animate={{ opacity: 1, width: "auto" }}
													exit={{ opacity: 0, width: 0 }}
													className="flex-1 truncate whitespace-nowrap"
												>
													{formatNavLabel(labelKey)}
												</motion.span>
											)}
										</AnimatePresence>
										{!isSidebarCollapsed &&
											badge !== undefined &&
											badge !== null &&
											badge !== 0 && (
												<span className="ml-auto flex h-5 min-w-[20px] items-center justify-center rounded-full bg-destructive px-1.5 font-semibold text-[11px] text-destructive-foreground">
													{badge}
												</span>
											)}
									</Link>
								);

								if (isSidebarCollapsed) {
									return (
										<Tooltip key={href}>
											<TooltipTrigger asChild>{NavLink}</TooltipTrigger>
											<TooltipContent
												side="right"
												className="ml-2 rounded-lg border-border/50 font-medium text-xs"
											>
												{formatNavLabel(labelKey)}
											</TooltipContent>
										</Tooltip>
									);
								}

								return <div key={href}>{NavLink}</div>;
							})}
						</div>
					</TooltipProvider>
				</motion.aside>

				{/* Main Content Area */}
				<main
					className={`prevent-overflow relative flex-1 min-w-0 overflow-y-auto overflow-x-hidden scroll-smooth bg-muted/20 pb-32 sm:pb-36 lg:pb-8 ${
						isPosPage ? "md:overflow-hidden md:pb-0 lg:pb-0" : ""
					}`}
					style={{
						WebkitOverflowScrolling: "touch",
						paddingBottom:
							navItems && navItems.length > 0
								? isPosPage
									? undefined
									: "calc(max(5.5rem, 4.5rem + env(safe-area-inset-bottom, 0px)) + 2.5rem)"
								: undefined,
					}}
				>
					<motion.div
						key={pathname}
						initial={{ opacity: 0, y: 15 }}
						animate={{ opacity: 1, y: 0, transitionEnd: { transform: "none" } }}
						exit={{ opacity: 0, y: -15 }}
						transition={{
							type: "spring",
							stiffness: 400,
							damping: 40,
							mass: 0.8,
						}}
						className={`mx-auto min-h-full w-full min-w-0 max-w-7xl p-2 pb-12 sm:p-4 sm:pb-16 md:p-6 md:pb-8 ${
							isPosPage ? "md:h-full md:p-2.5 md:pb-2.5 lg:p-3 lg:pb-3" : ""
						}`}
					>
						{children}
					</motion.div>
				</main>
			</div>

			{/* Mobile Bottom Navigation Bar (Phone-First Ergonomics & Smooth Animations) */}
			{navItems && navItems.length > 0 && (
				<nav
					aria-label="Mobile Navigation"
					className="fixed bottom-0 left-0 right-0 z-40 border-t border-border/60 bg-background/95 backdrop-blur-md shadow-lg lg:hidden"
					style={{
						paddingBottom: "max(0.5rem, env(safe-area-inset-bottom, 0px))",
					}}
				>
					<div className="flex w-full items-center justify-around px-1 py-1 sm:px-2 sm:py-1.5">
						{navItems.slice(0, navItems.length > 4 ? 4 : 5).map((item) => {
							const { href, labelKey, icon: Icon, badge } = item;
							const isActive = isNavItemActive(href);
							return (
								<Link
									key={href}
									href={href}
									className={`relative flex min-h-[44px] min-w-0 flex-1 flex-col items-center justify-center rounded-xl py-1 px-0.5 text-[10px] sm:text-[11px] font-medium transition-all active:scale-95 ${
										isActive
											? "text-primary font-bold"
											: "text-muted-foreground hover:text-foreground"
									}`}
								>
									{isActive && (
										<motion.div
											layoutId="mobile-bottom-nav-pill"
											className="absolute inset-x-1 inset-y-0.5 -z-10 rounded-xl bg-primary/10 dark:bg-primary/20"
											transition={{
												type: "spring",
												stiffness: 500,
												damping: 35,
											}}
										/>
									)}
									<div className="relative">
										<Icon
											className={`h-5 w-5 transition-transform ${isActive ? "scale-110" : ""}`}
										/>
										{badge !== undefined && badge !== null && badge !== 0 && (
											<span className="absolute -top-1 -right-2 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-bold text-destructive-foreground">
												{badge}
											</span>
										)}
									</div>
									<span className="mt-0.5 w-full truncate text-center leading-tight tracking-tight">
										{formatShortNavLabel(labelKey)}
									</span>
								</Link>
							);
						})}

						{/* Menu trigger button if more than 4 items */}
						{navItems.length > 4 && (
							<button
								type="button"
								onClick={() => setMobileMenuOpen(true)}
								className="relative flex min-h-[44px] min-w-0 flex-1 flex-col items-center justify-center rounded-xl py-1 px-0.5 text-[10px] sm:text-[11px] font-medium text-muted-foreground transition-all hover:text-foreground active:scale-95"
							>
								<MenuIcon className="h-5 w-5" />
								<span className="mt-0.5 truncate text-center leading-tight tracking-tight">
									More
								</span>
							</button>
						)}
					</div>
				</nav>
			)}

			{(pathname?.startsWith("/customer") || role === "customer") && (
				<ChatWidget />
			)}
		</div>
	);
}

export function AppLayoutWithBranch({
	children,
	navItems,
	namespace,
	role,
}: {
	children: React.ReactNode;
	navItems: NavItem[];
	namespace?: string;
	role?: string;
}) {
	return (
		<BranchProvider>
			<AppLayout navItems={navItems} namespace={namespace} role={role}>
				{children}
			</AppLayout>
		</BranchProvider>
	);
}
