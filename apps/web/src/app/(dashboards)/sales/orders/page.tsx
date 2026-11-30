// @ts-nocheck
"use client";

import { Button } from "@evaluna/ui/components/button";
import { Card, CardContent, CardHeader } from "@evaluna/ui/components/card";
import {
	type Column,
	DataTable,
	type ExportColumn,
	TableActionButton,
	TableActions,
} from "@evaluna/ui/components/data-table";
import {
	Dialog,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@evaluna/ui/components/dialog";
import { Input } from "@evaluna/ui/components/input";
import { Label } from "@evaluna/ui/components/label";
import {
	type FilterOption,
	SearchFilter,
} from "@evaluna/ui/components/search-filter";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@evaluna/ui/components/select";
import { Skeleton } from "@evaluna/ui/components/skeleton";
import { useForm } from "@tanstack/react-form";
import { useQueryClient } from "@tanstack/react-query";
import {
	BarChart3Icon,
	CalendarDaysIcon,
	CalendarIcon,
	CopyIcon,
	EyeIcon,
	FilePenIcon,
	PrinterIcon,
	RotateCcwIcon,
	ShoppingCartIcon,
	TrashIcon,
	XIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { z } from "zod/v4";
import { DeleteConfirmationDialog } from "@/components/delete-confirmation-dialog";
import { DateFilterBar } from "@/components/shared/filters/date-filter-bar";
import { useDebounce } from "@/hooks/use-debounce";
import { useTRPC } from "@/lib/trpc/client";
import type { RouterOutputs } from "@/lib/trpc/router";
import { cn, formatCurrency } from "@/lib/utils";

type Order = RouterOutputs["orders"]["list"][number];
type OrderStatus = "completed" | "pending" | "cancelled";

export default function OrdersPage() {
	const router = useRouter();
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const [searchTerm, setSearchTerm] = useState("");
	const [statusFilter, setStatusFilter] = useState("all");
	const [startDate, setStartDate] = useState("");
	const [endDate, setEndDate] = useState("");
	const [datePreset, setDatePreset] = useState("all");
	const [page, setPage] = useState(1);
	const pageSize = 50;

	const debouncedSearch = useDebounce(searchTerm, 300);

	const {
		data: orders = [],
		isLoading,
		isFetching,
		error,
	} = trpc.orders.list.useQuery(
		{
			page,
			limit: pageSize,
			search: debouncedSearch.trim() || undefined,
			status: statusFilter !== "all" ? statusFilter : undefined,
			startDate: startDate || undefined,
			endDate: endDate || undefined,
		},
		{
			staleTime: 30 * 1000,
			refetchOnMount: true,
			placeholderData: (previousData) => previousData,
		},
	);

	const totalSalesAmount = useMemo(() => {
		return orders.reduce((sum, order) => {
			if (order.status === "cancelled" && statusFilter !== "cancelled") {
				return sum;
			}
			return sum + (Number(order.total_amount) || 0);
		}, 0);
	}, [orders, statusFilter]);

	let tRaw: any = null;
	let tcRaw: any = null;
	try {
		tRaw = useTranslations("orders");
	} catch (e) {}
	try {
		tcRaw = useTranslations("common");
	} catch (e) {}
	const locale = useLocale();

	const commonDict: Record<string, { en: string; hi: string }> = {
		previous: { en: "Previous", hi: "पिछला" },
		next: { en: "Next", hi: "अगला" },
		all: { en: "All", hi: "सभी" },
		completed: { en: "Completed", hi: "पूरा हुआ" },
		pending: { en: "Pending", hi: "लंबित" },
		cancelled: { en: "Cancelled", hi: "निरस्त" },
		total: { en: "Total Amount", hi: "कुल राशि" },
		status: { en: "Status", hi: "स्थिति" },
		paymentMode: { en: "Payment Status", hi: "भुगतान स्थिति" },
		date: { en: "Date & Time", hi: "दिनांक" },
		actions: { en: "Actions", hi: "कार्रवाई" },
		edit: { en: "Edit Order", hi: "ऑर्डर संपादन" },
		view: { en: "View Details", hi: "विवरण देखें" },
		cancel: { en: "Cancel", hi: "रद्द करें" },
		save: { en: "Save Changes", hi: "सहेजें" },
		totalRequired: { en: "Total amount is required", hi: "कुल राशि आवश्यक है" },
		orderId: { en: "Order / Bill / Invoice #", hi: "ऑर्डर / बिल / इनवॉइस #" },
	};

	const tc = (key: string) => {
		try {
			if (tcRaw) {
				const val = tcRaw(key);
				if (
					val &&
					typeof val === "string" &&
					!val.includes("MISSING_MESSAGE") &&
					!val.includes("Could not resolve")
				) {
					return val;
				}
			}
		} catch (e) {}
		const entry = commonDict[key];
		if (entry) return locale === "hi" ? entry.hi : entry.en;
		return key.charAt(0).toUpperCase() + key.slice(1);
	};

	const t = (key: string) => {
		try {
			if (tRaw) {
				const val = tRaw(key);
				if (
					val &&
					typeof val === "string" &&
					!val.includes("MISSING_MESSAGE") &&
					!val.includes("Could not resolve")
				) {
					return val;
				}
			}
		} catch (e) {}
		const entry = commonDict[key];
		if (entry) return locale === "hi" ? entry.hi : entry.en;
		return key.charAt(0).toUpperCase() + key.slice(1);
	};

	const orderEditSchema = z.object({
		total: z.string().min(1, t("totalRequired")),
		status: z.enum(["completed", "pending", "cancelled"]),
	});

	const statusFilterOptions: FilterOption[] = [
		{ label: tc("all"), value: "all" },
		{ label: "Confirmed / Active", value: "confirmed", variant: "primary" },
		{ label: "Pending Review", value: "pending_review", variant: "warning" },
		{ label: "Completed", value: "completed", variant: "success" },
		{ label: tc("cancelled"), value: "cancelled", variant: "danger" },
	];

	const tableColumns: Column<Order>[] = [
		{
			key: "id",
			header: t("orderId"),
			sortable: true,
			render: (row) => (
				<div className="flex flex-col">
					<span className="font-bold text-foreground">#{row.id}</span>
					<span className="whitespace-nowrap font-medium text-[11px] text-muted-foreground">
						{locale === "hi" ? "बिल & इनवॉइस: #" : "Bill & Inv: #"}
						{row.id}
					</span>
				</div>
			),
		},
		{
			key: "customer",
			header: t("customer"),
			sortable: true,
			accessorFn: (row) => row.customer?.name || "Walk-in Customer",
			render: (row) => row.customer?.name || "Walk-in Customer",
		},
		{
			key: "total_amount",
			header: tc("total"),
			sortable: true,
			accessorFn: (row) => row.total_amount,
			render: (row) => formatCurrency(row.total_amount, locale),
		},
		{
			key: "status",
			header: tc("status"),
			sortable: true,
			render: (row) => {
				const s = (row.status ?? "pending").toLowerCase();
				const statusConfig: Record<
					string,
					{ label: string; cls: string; bg: string }
				> = {
					confirmed: {
						label: "Sent to Picker",
						cls: "text-blue-700 dark:text-blue-400 font-semibold",
						bg: "bg-blue-500/10 border border-blue-500/20",
					},
					completed: {
						label: "Completed",
						cls: "text-emerald-700 dark:text-emerald-400 font-semibold",
						bg: "bg-emerald-500/10 border border-emerald-500/20",
					},
					delivered: {
						label: "Delivered",
						cls: "text-emerald-700 dark:text-emerald-400 font-semibold",
						bg: "bg-emerald-500/10 border border-emerald-500/20",
					},
					billed: {
						label: "Billed",
						cls: "text-emerald-700 dark:text-emerald-400 font-semibold",
						bg: "bg-emerald-500/10 border border-emerald-500/20",
					},
					ready_for_dispatch: {
						label: "Packed & Ready",
						cls: "text-indigo-700 dark:text-indigo-400 font-semibold",
						bg: "bg-indigo-500/10 border border-indigo-500/20",
					},
					in_transit: {
						label: "Out for Delivery",
						cls: "text-amber-700 dark:text-amber-400 font-semibold",
						bg: "bg-amber-500/10 border border-amber-500/20",
					},
					pending: {
						label: "Pending Review",
						cls: "text-amber-700 dark:text-amber-400 font-semibold",
						bg: "bg-amber-500/10 border border-amber-500/20",
					},
					pending_review: {
						label: "Pending Review",
						cls: "text-yellow-700 dark:text-yellow-400 font-semibold",
						bg: "bg-yellow-500/10 border border-yellow-500/20",
					},
					under_review: {
						label: "Under Review",
						cls: "text-amber-700 dark:text-amber-400 font-semibold",
						bg: "bg-amber-500/10 border border-amber-500/20",
					},
					cancelled: {
						label: "Cancelled",
						cls: "text-red-700 dark:text-red-400 font-semibold",
						bg: "bg-red-500/10 border border-red-500/20",
					},
				};

				const config = statusConfig[s] ?? {
					label: s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
					cls: "text-muted-foreground",
					bg: "bg-muted border border-border/50",
				};

				return (
					<span
						className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs ${config.cls} ${config.bg}`}
					>
						{config.label}
					</span>
				);
			},
		},
		{
			key: "finance_status",
			header: tc("paymentMode") || "Payment Status",
			sortable: false,
			render: (row: any) => {
				const fs = row.finance_status ?? "pending_collection";
				const map: Record<string, { label: string; cls: string; bg: string }> =
					{
						pending_collection: {
							label: "Pending Driver Collection",
							cls: "text-yellow-700 dark:text-yellow-400 font-medium",
							bg: "bg-yellow-500/10 border border-yellow-500/20",
						},
						driver_collected: {
							label: "Driver Collected ✓",
							cls: "text-blue-700 dark:text-blue-400 font-medium",
							bg: "bg-blue-500/10 border border-blue-500/20",
						},
						partially_paid: {
							label: "⚠️ Short Payment / Udhaar",
							cls: "text-amber-700 dark:text-amber-400 font-bold",
							bg: "bg-amber-500/15 border border-amber-500/30",
						},
						paid: {
							label: "Paid in Full ✓",
							cls: "text-emerald-700 dark:text-emerald-400 font-semibold",
							bg: "bg-emerald-500/10 border border-emerald-500/20",
						},
						finance_submitted: {
							label: "Submitted to Finance",
							cls: "text-purple-700 dark:text-purple-400 font-medium",
							bg: "bg-purple-500/10 border border-purple-500/20",
						},
						reconciled: {
							label: "Reconciled (Completed) ✓",
							cls: "text-emerald-700 dark:text-emerald-400 font-semibold",
							bg: "bg-emerald-500/10 border border-emerald-500/20",
						},
					};
				const { label, cls, bg } = map[fs] ?? map.pending_collection;
				return (
					<span
						className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] ${cls} ${bg}`}
					>
						{label}
					</span>
				);
			},
		},
		{
			key: "created_at",
			header: tc("date"),
			sortable: true,
			hideOnMobile: true,
			accessorFn: (row) =>
				row.created_at ? new Date(row.created_at).getTime() : 0,
			render: (row) =>
				row.created_at
					? new Date(row.created_at).toLocaleDateString("en-IN", {
							timeZone: "Asia/Kolkata",
							day: "2-digit",
							month: "2-digit",
							year: "numeric",
						})
					: "",
		},
	];

	const exportColumns: ExportColumn<Order>[] = [
		{ key: "id", header: t("orderId"), getValue: (o) => o.id },
		{
			key: "customer",
			header: t("customer"),
			getValue: (o) => o.customer?.name || "Walk-in Customer",
		},
		{
			key: "total",
			header: tc("total"),
			getValue: (o) => o.total_amount,
		},
		{
			key: "status",
			header: tc("status"),
			getValue: (o) => {
				const s = (o.status ?? "pending").toLowerCase();
				return s === "completed" || s === "confirmed" || s === "billed"
					? "completed"
					: s;
			},
		},
		{
			key: "date",
			header: tc("date"),
			getValue: (o) =>
				o.created_at
					? new Date(o.created_at).toLocaleDateString("en-IN", {
							timeZone: "Asia/Kolkata",
							day: "2-digit",
							month: "2-digit",
							year: "numeric",
						})
					: "",
		},
	];

	const [isDialogOpen, setIsDialogOpen] = useState(false);
	const [isDeleteOpen, setIsDeleteOpen] = useState(false);
	const [editingId, setEditingId] = useState<number | null>(null);
	const [deleteId, setDeleteId] = useState<number | null>(null);
	const [editCustomerName, setEditCustomerName] = useState("");
	const [statusChangeReason, setStatusChangeReason] = useState("");
	const [selectedStatus, setSelectedStatus] = useState<OrderStatus>("pending");

	// Cancellation modal state with preset reasons & custom typing option
	const [cancelReasonPreset, setCancelReasonPreset] = useState<string>("");
	const [customCancelReason, setCustomCancelReason] = useState<string>("");

	const utils = trpc.useUtils();

	const ordersListQueryInput = {
		page,
		limit: pageSize,
		search: debouncedSearch.trim() || undefined,
		status: statusFilter !== "all" ? statusFilter : undefined,
		startDate: startDate || undefined,
		endDate: endDate || undefined,
	};

	const updateMutation = trpc.orders.update.useMutation({
		onMutate: async (variables) => {
			await utils.orders.list.cancel(ordersListQueryInput);
			const prev = utils.orders.list.getData(ordersListQueryInput);
			utils.orders.list.setData(ordersListQueryInput, (old: any) => {
				if (!Array.isArray(old)) return old;
				return old.map((order: any) =>
					order.id === variables.id
						? {
								...order,
								status: variables.status ?? order.status,
								total_amount:
									variables.totalAmount !== undefined
										? String(variables.totalAmount)
										: order.total_amount,
							}
						: order,
				);
			});
			setIsDialogOpen(false);
			return { prev };
		},
		onSuccess: () => {
			toast.success(t("updated"));
		},
		onError: (_err, _vars, ctx) => {
			if (ctx?.prev) utils.orders.list.setData(ordersListQueryInput, ctx.prev);
			toast.error(t("updateError"));
		},
	});

	const cancelMutation = trpc.orders.cancelOrder.useMutation({
		onMutate: async (variables) => {
			await utils.orders.list.cancel(ordersListQueryInput);
			const prev = utils.orders.list.getData(ordersListQueryInput);
			utils.orders.list.setData(ordersListQueryInput, (old: any) => {
				if (!Array.isArray(old)) return old;
				return old.map((order: any) =>
					order.id === variables.orderId
						? { ...order, status: "cancelled" }
						: order,
				);
			});
			setIsDeleteOpen(false);
			return { prev };
		},
		onSuccess: () => {
			utils.pos.invalidate();
			toast.success(
				locale === "hi"
					? `ऑर्डर ORD-${deleteId} सफलतापूर्वक निरस्त किया गया और स्टॉक इन्वेंट्री में तुरंत वापस जोड़ दिया गया.`
					: `Order ORD-${deleteId} cancelled and items immediately restored to inventory.`,
			);
			setDeleteId(null);
			setCancelReasonPreset("");
			setCustomCancelReason("");
		},
		onError: (err, _vars, ctx) => {
			if (ctx?.prev) utils.orders.list.setData(ordersListQueryInput, ctx.prev);
			toast.error(
				locale === "hi"
					? `ऑर्डर निरस्त करने में विफल: ${err.message}`
					: `Failed to cancel order: ${err.message}`,
			);
		},
	});

	const CANCEL_REASON_PRESETS = [
		"Customer Request / Cancelled Call (ग्राहक ने मना किया)",
		"Duplicate Order / Wrong Entry (गलत ऑर्डर प्रविष्टि)",
		"Item Out of Stock / Unavailability (सामान स्टॉक में नहीं है)",
		"Pricing Error / Discount Dispute (कीमत / डिस्काउंट विवाद)",
		"Delayed Dispatch / Delivery Issue (डिलीवरी देरी)",
		"Other Reason / Write Below",
	];

	const getFinalCancelReason = (): string => {
		if (
			cancelReasonPreset === "Other Reason / Write Below" ||
			!cancelReasonPreset
		) {
			return customCancelReason.trim();
		}
		if (customCancelReason.trim()) {
			return `${cancelReasonPreset} - ${customCancelReason.trim()}`;
		}
		return cancelReasonPreset;
	};

	const handleDelete = () => {
		const finalReason = getFinalCancelReason();
		if (!finalReason) {
			toast.error(
				locale === "hi"
					? "कृपया ऑर्डर निरस्त करने का कारण चुनें या दर्ज करें!"
					: "Please select or type a reason before cancelling!",
			);
			return;
		}

		if (deleteId !== null) {
			cancelMutation.mutate({
				id: deleteId,
				reason: finalReason,
			});
		}
	};

	const form = useForm({
		defaultValues: { total: "", status: "pending" as OrderStatus },
		validators: {
			onSubmit: orderEditSchema,
		},
		onSubmit: ({ value }) => {
			if (editingId !== null) {
				if (value.status === "pending" || value.status === "cancelled") {
					if (!statusChangeReason.trim()) {
						toast.error(
							locale === "hi"
								? "आगे बढ़ने के लिए कारण दर्ज करना आवश्यक है!"
								: "Entering a reason is required to proceed!",
						);
						return;
					}
				}

				updateMutation.mutate({
					id: editingId,
					status: value.status,
				});
			}
		},
	});

	const openEdit = (o: Order) => {
		setEditingId(o.id);
		setEditCustomerName(o.customer?.name || "Walk-in Customer");
		setStatusChangeReason("");
		const initialStatus = (o.status ?? "pending") as OrderStatus;
		setSelectedStatus(initialStatus);
		form.reset();
		form.setFieldValue("total", o.total_amount);
		form.setFieldValue("status", initialStatus);
		setIsDialogOpen(true);
	};

	const actionsColumn: Column<Order> = {
		key: "actions",
		header: tc("actions"),
		render: (row: any) => {
			const isCollectedOrSettled =
				row.finance_status === "driver_collected" ||
				row.finance_status === "finance_submitted" ||
				row.finance_status === "reconciled";

			return (
				<TableActions>
					<TableActionButton
						onClick={() => openEdit(row)}
						icon={<FilePenIcon className="h-4 w-4" />}
						label={tc("edit")}
					/>
					<Button
						size="icon"
						variant="ghost"
						className="text-blue-600 hover:bg-blue-50 hover:text-blue-700 dark:text-blue-400 dark:hover:bg-blue-950/40"
						title={locale === "hi" ? "POS में क्लोन करें (Clone to POS)" : "Clone to POS"}
						onClick={(e) => {
							e.stopPropagation();
							router.push(`/sales/pos?clone=${row.id}`);
						}}
					>
						<CopyIcon className="h-4 w-4" />
						<span className="sr-only">Clone to POS</span>
					</Button>
					<Button
						size="icon"
						variant="ghost"
						className="text-emerald-600 hover:bg-emerald-50 hover:text-emerald-700 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
						title={locale === "hi" ? "बिल प्रिंट करें (Print Bill)" : "Print Bill"}
						onClick={(e) => {
							e.stopPropagation();
							router.push(
								`/sales/pos?completedOrderId=${row.id}&returnUrl=/sales/orders`,
							);
						}}
					>
						<PrinterIcon className="h-4 w-4" />
						<span className="sr-only">Print Bill</span>
					</Button>
					<Button
						size="icon"
						variant="ghost"
						title={tc("view")}
						onClick={(e) => {
							e.stopPropagation();
							router.push(`/sales/orders/${row.id}`);
						}}
					>
						<EyeIcon className="h-4 w-4 text-slate-600" />
						<span className="sr-only">{tc("view")}</span>
					</Button>
					{!isCollectedOrSettled && (
						<Button
							size="icon"
							variant="ghost"
							className="text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/40"
							onClick={(e) => {
								e.stopPropagation();
								setDeleteId(row.id);
								setIsDeleteOpen(true);
							}}
							title={
								locale === "hi"
									? "ऑर्डर निरस्त करें (Cancelled Orders)"
									: "Cancel & Archive Order"
							}
						>
							<TrashIcon className="h-4 w-4" />
							<span className="sr-only">{tc("cancel")}</span>
						</Button>
					)}
				</TableActions>
			);
		},
	};

	return (
		<Card className="flex flex-col gap-4 p-3 sm:gap-6 sm:p-6">
			<CardHeader className="space-y-3 p-0">
				<div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
					<div className="flex-1">
						<SearchFilter
							search={searchTerm}
							onSearchChange={(val) => {
								setSearchTerm(val);
								setPage(1);
							}}
							searchPlaceholder={t("searchPlaceholder")}
							filters={[
								{
									options: statusFilterOptions,
									value: statusFilter,
									onChange: (val) => {
										setStatusFilter(val);
										setPage(1);
									},
								},
							]}
						/>
					</div>
					<Link href="/sales/reports">
						<Button
							variant="outline"
							size="sm"
							className="h-10 gap-2 border-blue-200 bg-blue-50/50 font-semibold text-blue-700 text-xs hover:bg-blue-100 hover:text-blue-800 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-400"
						>
							<BarChart3Icon className="h-4 w-4" />
							{locale === "hi"
								? "बिक्री रिपोर्ट व एनालिटिक्स"
								: "Sales Reports & Analytics"}
						</Button>
					</Link>
				</div>

				<DateFilterBar
					startDate={startDate}
					endDate={endDate}
					datePreset={datePreset}
					totalCount={orders.length}
					countLabel={locale === "hi" ? "ऑर्डर" : "orders"}
					totalAmount={totalSalesAmount}
					amountLabel={locale === "hi" ? "कुल बिक्री:" : "Total Sales:"}
					onDateChange={(start, end, preset) => {
						setStartDate(start);
						setEndDate(end);
						setDatePreset(preset);
						setPage(1);
					}}
				/>
			</CardHeader>
			<CardContent className="space-y-4 p-0">
				{isLoading && orders.length === 0 ? (
					<div className="space-y-3 p-4">
						{Array.from({ length: 5 }).map((_, i) => (
							<div key={i} className="flex items-center gap-4">
								<Skeleton className="h-4 w-12" />
								<Skeleton className="h-4 w-32" />
								<Skeleton className="h-4 w-20" />
								<Skeleton className="h-4 w-20" />
								<Skeleton className="h-4 w-24" />
								<Skeleton className="h-8 w-24" />
							</div>
						))}
					</div>
				) : error && orders.length === 0 ? (
					<div className="flex flex-col items-center justify-center gap-3 py-12 text-center border-border/60 border-dashed rounded-lg border p-8">
						<div className="flex h-12 w-12 items-center justify-center rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400">
							<ShoppingCartIcon className="h-6 w-6" />
						</div>
						<div>
							<p className="font-semibold text-base text-foreground">
								Error Loading Customer Orders
							</p>
							<p className="text-muted-foreground text-sm">
								{error.message || "Failed to load orders."}
							</p>
						</div>
					</div>
				) : (
					<div
						className={cn(
							"relative transition-opacity",
							isFetching && "opacity-75",
						)}
					>
						<DataTable
							data={orders}
							columns={[...tableColumns, actionsColumn]}
							exportColumns={exportColumns}
							exportFilename="orders"
							emptyMessage={t("noOrders")}
							emptyIcon={<ShoppingCartIcon className="h-8 w-8" />}
							defaultSort={[{ id: "created_at", desc: true }]}
						/>
					</div>
				)}
				<div className="flex items-center justify-between border-t pt-4 text-muted-foreground text-xs">
					<span>
						{orders.length === pageSize
							? `Showing ${(page - 1) * pageSize + 1} - ${page * pageSize}`
							: `Showing ${(page - 1) * pageSize + 1} - ${(page - 1) * pageSize + orders.length}`}
					</span>
					<div className="flex items-center gap-2">
						<Button
							variant="outline"
							size="sm"
							onClick={() => setPage((p) => Math.max(1, p - 1))}
							disabled={page === 1 || isLoading}
						>
							{tc("previous") || "Previous"}
						</Button>
						<span className="px-2 font-medium text-foreground">
							Page {page}
						</span>
						<Button
							variant="outline"
							size="sm"
							onClick={() => setPage((p) => p + 1)}
							disabled={orders.length < pageSize || isLoading}
						>
							{tc("next") || "Next"}
						</Button>
					</div>
				</div>
			</CardContent>

			<Dialog
				open={isDialogOpen}
				onOpenChange={(open) => {
					if (!open) setIsDialogOpen(false);
				}}
			>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>{t("editOrder")}</DialogTitle>
					</DialogHeader>
					<form
						onSubmit={(e) => {
							e.preventDefault();
							e.stopPropagation();
							form.handleSubmit();
						}}
					>
						<div className="grid gap-4 py-4">
							<div className="flex flex-col gap-2 sm:grid sm:grid-cols-4 sm:items-center sm:gap-4">
								<Label htmlFor="customerName">{t("customer")}</Label>
								<Input
									id="customerName"
									value={editCustomerName}
									disabled
									className="col-span-3"
								/>
							</div>
							<form.Field name="total">
								{(field) => (
									<div className="flex flex-col gap-2 sm:grid sm:grid-cols-4 sm:items-center sm:gap-4">
										<Label htmlFor="total">{tc("total")}</Label>
										<div className="col-span-3">
											<Input
												id="total"
												type="number"
												value={field.state.value}
												disabled
												className="bg-muted"
											/>
										</div>
									</div>
								)}
							</form.Field>
							<form.Field name="status">
								{(field) => (
									<div className="flex flex-col gap-2 sm:grid sm:grid-cols-4 sm:items-center sm:gap-4">
										<Label htmlFor="status">{tc("status")}</Label>
										<Select
											value={field.state.value}
											onValueChange={(value) => {
												field.handleChange(value as OrderStatus);
												setSelectedStatus(value as OrderStatus);
											}}
										>
											<SelectTrigger id="status" className="col-span-3">
												<SelectValue placeholder={t("selectStatus")} />
											</SelectTrigger>
											<SelectContent>
												<SelectItem value="completed">
													{tc("completed")}
												</SelectItem>
												<SelectItem value="pending">{tc("pending")}</SelectItem>
												<SelectItem value="cancelled">
													{tc("cancelled")}
												</SelectItem>
											</SelectContent>
										</Select>
									</div>
								)}
							</form.Field>
							{(selectedStatus === "pending" ||
								selectedStatus === "cancelled") && (
								<div className="flex flex-col gap-2 transition-all duration-200 sm:grid sm:grid-cols-4 sm:gap-4">
									<Label
										htmlFor="reason"
										className="font-bold text-amber-600 text-xs dark:text-amber-400"
									>
										{locale === "hi" ? "बदलने का कारण" : "Reason Required"} *
									</Label>
									<div className="col-span-3">
										<textarea
											id="reason"
											placeholder={
												locale === "hi"
													? "इस स्थिति में बदलाव का कारण यहाँ दर्ज करें (अनिवार्य)..."
													: "Enter the mandatory reason for this status change..."
											}
											value={statusChangeReason}
											onChange={(e) => setStatusChangeReason(e.target.value)}
											className="min-h-[60px] w-full rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-foreground text-xs placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-amber-500"
											required
										/>
									</div>
								</div>
							)}
						</div>
						<DialogFooter>
							<Button
								variant="secondary"
								onClick={() => setIsDialogOpen(false)}
							>
								{tc("cancel")}
							</Button>
							<Button type="submit" disabled={updateMutation.isPending}>
								{t("updateOrder")}
							</Button>
						</DialogFooter>
					</form>
				</DialogContent>
			</Dialog>

			{/* Order Cancellation Modal with mandatory reason selection & write-in note */}
			<Dialog
				open={isDeleteOpen}
				onOpenChange={(open) => {
					setIsDeleteOpen(open);
					if (!open) {
						setCancelReasonPreset("");
						setCustomCancelReason("");
					}
				}}
			>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2 font-bold text-lg text-red-600 dark:text-red-400">
							<TrashIcon className="h-5 w-5 text-red-600" />
							{locale === "hi"
								? `ऑर्डर ORD-${deleteId} निरस्त करें`
								: `Cancel Order ORD-${deleteId}`}
						</DialogTitle>
						<div className="mt-1 text-muted-foreground text-xs">
							{locale === "hi"
								? "यह ऑर्डर 'निरस्त ऑर्डर (Cancelled Orders)' पेज पर आर्काइव में स्टोर रहेगा. आगे बढ़ने के लिए निरस्तीकरण का कारण चुनें या लिखें."
								: "This order will be stored safely in 'Cancelled Orders' page. Please select or write a reason to proceed."}
						</div>
					</DialogHeader>

					<div className="space-y-4 py-2">
						{/* Preset Reasons Radio List */}
						<div className="space-y-1.5">
							<Label className="flex items-center justify-between font-bold text-foreground text-xs">
								<span>
									{locale === "hi"
										? "निरस्त करने का कारण चुनें *"
										: "Select Cancellation Reason *"}
								</span>
								<span className="font-semibold text-[10px] text-amber-600">
									{locale === "hi" ? "आवश्यक" : "Mandatory"}
								</span>
							</Label>
							<div className="grid max-h-48 grid-cols-1 gap-1.5 overflow-y-auto pr-1">
								{CANCEL_REASON_PRESETS.map((reason) => (
									<button
										key={reason}
										type="button"
										onClick={() => {
											setCancelReasonPreset(reason);
										}}
										className={`rounded-lg border p-2.5 text-left text-xs transition-all ${
											cancelReasonPreset === reason
												? "border-red-500 bg-red-50 font-semibold text-red-950 shadow-xs dark:border-red-800 dark:bg-red-950/40 dark:text-red-200"
												: "border-border text-foreground hover:bg-muted/60"
										}`}
									>
										{reason}
									</button>
								))}
							</div>
						</div>

						{/* Custom Reason Text Input */}
						<div className="space-y-1.5">
							<Label
								htmlFor="customCancelNote"
								className="font-semibold text-foreground text-xs"
							>
								{locale === "hi"
									? "अपना कारण लिखें (या अतिरिक्त टिप्पणी):"
									: "Write your own reason / Additional note:"}
							</Label>
							<textarea
								id="customCancelNote"
								rows={2}
								placeholder={
									locale === "hi"
										? "यहाँ अपना कारण टाइप करें..."
										: "Type your reason here..."
								}
								value={customCancelReason}
								onChange={(e) => setCustomCancelReason(e.target.value)}
								className="w-full rounded-md border border-input bg-background p-2.5 text-foreground text-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
							/>
						</div>

						{/* Live selection preview */}
						{getFinalCancelReason() && (
							<div className="rounded-lg border border-red-200/60 bg-red-50/80 p-2.5 text-red-900 text-xs dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
								<span className="font-bold">
									{locale === "hi" ? "दर्ज कारण:" : "Selected Reason:"}{" "}
								</span>
								<span className="italic">{getFinalCancelReason()}</span>
							</div>
						)}
					</div>

					<DialogFooter className="gap-2 sm:gap-0">
						<Button
							variant="outline"
							onClick={() => {
								setIsDeleteOpen(false);
								setCancelReasonPreset("");
								setCustomCancelReason("");
							}}
							disabled={cancelMutation.isPending}
						>
							{tc("cancel")}
						</Button>
						<Button
							variant="destructive"
							className="bg-red-600 font-bold hover:bg-red-700"
							onClick={handleDelete}
							disabled={!getFinalCancelReason() || cancelMutation.isPending}
						>
							{cancelMutation.isPending
								? locale === "hi"
									? "निरस्त हो रहा है..."
									: "Cancelling..."
								: locale === "hi"
									? "निरस्त करें और सहेजें"
									: "Cancel & Archive Order"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</Card>
	);
}
