"use client";

import dynamic from "next/dynamic";
import { Badge } from "@evaluna/ui/components/badge";
import { generateDeliveryReceiptWhatsAppLink } from "@/lib/whatsapp";

const UpiQrDialog = dynamic(
	() => import("@/components/pos/UpiQrDialog").then((m) => m.UpiQrDialog),
	{ ssr: false },
);

const CashDenominationsModal = dynamic(
	() =>
		import("@/components/shared/CashDenominationsModal").then(
			(m) => m.CashDenominationsModal,
		),
	{ ssr: false },
);

const DeliveryProofCapture = dynamic(
	() =>
		import("@/components/driver/DeliveryProofCapture").then(
			(m) => m.DeliveryProofCapture,
		),
	{ ssr: false },
);
import { Button } from "@evaluna/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "@evaluna/ui/components/card";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@evaluna/ui/components/dialog";
import { Input } from "@evaluna/ui/components/input";
import { Label } from "@evaluna/ui/components/label";
import { Textarea } from "@evaluna/ui/components/textarea";
import {
	AlertTriangle,
	ArrowLeft,
	Banknote,
	Check,
	CheckCircle,
	CheckSquare,
	ChevronDown,
	ChevronRight,
	ChevronUp,
	CreditCard,
	FileText,
	Filter,
	IndianRupee,
	Layers,
	MapPin,
	MessageCircle,
	Minus,
	Navigation,
	Package,
	Phone,
	Plus,
	Printer,
	QrCode,
	RefreshCw,
	Search,
	Truck,
	User,
	X,
	CalendarDays,
	Clock,
	Tag,
	PlusCircle,
	History,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { SaleCompletionScreen } from "@/components/pos/SaleCompletionScreen";
import {
	formatDateDisplay,
	getTodayStr,
	getTomorrowStr,
	getYesterdayStr,
} from "@/components/shared/filters/date-filter-bar";
import { useTRPC } from "@/lib/trpc/client";

type OrderItemHandover = {
	id: number;
	order_id?: number | null;
	product_id?: number | null;
	name: string;
	originalQty: number;
	deliveredQty: number;
	returnedQty: number;
	price: number;
	returnReason?: string;
	checked?: boolean;
	isVanStock?: boolean;
};

const RETURN_PRESET_REASONS = [
	"Damaged Packaging (पैकेजिंग क्षति)",
	"Customer Refused / Excess (ग्राहक ने लेने से मना किया)",
	"Wrong Item / Variant (गलत सामान)",
	"Expired / Near Expiry (खराब गुणवत्ता)",
	"Short Supply / Missing (कम मात्रा)",
	"Custom / Other Reason",
];

// ─── Helpers ─────────────────────────────────────────────────────────────────

function getStatusVariant(
	status: string,
): "default" | "secondary" | "destructive" | "outline" {
	if (status === "delivered" || status === "completed") return "secondary";
	if (status === "failed") return "destructive";
	if (status === "started" || status === "out_for_delivery" || status === "in_transit")
		return "default";
	return "outline";
}

function getStatusLabel(status: string): string {
	if (status === "delivered" || status === "completed") return "Delivered ✓";
	if (status === "failed") return "Failed ✗";
	if (status === "started" || status === "out_for_delivery" || status === "in_transit")
		return "Out for Delivery";
	if (status === "loaded" || status === "ready_for_loading") return "Loaded";
	if (status === "partially_delivered") return "Partial";
	return "Pending";
}

function DecimalQtyInput({
	value,
	max,
	onChange,
	className,
	disabled,
}: {
	value: number;
	max: number;
	onChange: (val: number) => void;
	className?: string;
	disabled?: boolean;
}) {
	const [text, setText] = useState<string>(String(value));
	const [isFocused, setIsFocused] = useState(false);

	useEffect(() => {
		if (!isFocused) {
			setText(String(value));
		}
	}, [value, isFocused]);

	const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
		const raw = e.target.value;
		setText(raw);
		const parsed = parseFloat(raw);
		if (!isNaN(parsed)) {
			const clamped = Math.max(0, Math.min(max, parsed));
			onChange(Math.round(clamped * 1000) / 1000);
		} else if (raw === "" || raw === "0") {
			onChange(0);
		}
	};

	const handleBlur = () => {
		setIsFocused(false);
		const parsed = parseFloat(text);
		const final = isNaN(parsed) ? 0 : Math.max(0, Math.min(max, parsed));
		const rounded = Math.round(final * 1000) / 1000;
		setText(String(rounded));
		onChange(rounded);
	};

	return (
		<input
			type="number"
			step="any"
			min="0"
			max={max}
			disabled={disabled}
			value={text}
			onFocus={() => setIsFocused(true)}
			onChange={handleChange}
			onBlur={handleBlur}
			className={
				className ||
				"w-12 sm:w-14 text-center font-bold font-mono text-xs text-foreground bg-transparent border-0 focus:outline-none focus:ring-1 focus:ring-blue-500 rounded py-0.5"
			}
		/>
	);
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function DriverLiveDeliveryPage() {
	let locale = "en";
	try {
		locale = useLocale();
	} catch {
		locale = "en";
	}

	let tRaw: any = null;
	try {
		tRaw = useTranslations();
	} catch (e) {}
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
		return key;
	};

	const trpc = useTRPC();
	const {
		data: dashboardData,
		isLoading: isDashboardLoading,
		refetch: refetchDashboard,
	} = trpc.driver.getMobileDashboard.useQuery({}, {
		staleTime: 300000, refetchOnWindowFocus: false,
	});

	const {
		data: directRouteStops,
		isLoading: isRouteLoading,
		refetch: refetchStops,
	} = trpc.driver.getRouteStops.useQuery(undefined, {
		staleTime: 300000, refetchOnWindowFocus: false,
	});

	const isLoading = isDashboardLoading || isRouteLoading;
	const refetch = () => {
		refetchDashboard();
		refetchStops();
		refetchVanStock();
	};

	const submitHandover = trpc.driver.submitDeliveryHandover.useMutation({
		onSuccess: () => {
			toast.success(
				locale === "hi"
					? "डिलीवरी हैंडओवर एवं भुगतान सफलतापूर्वक रिकॉर्ड किया गया!"
					: "Delivery Handover & Payment Settlement recorded successfully!",
			);
			setBillModalOpen(true);
			refetch();
			trpc.driver.getDeliveryHistory.invalidate();
			trpc.orders.list.invalidate();
		},
		onError: (err) => {
			toast.error(err.message || "Failed to submit delivery handover.");
		},
	});

	// Phase: null = stops list view, number = handover view for that stop ID
	const [handoverStopId, setHandoverStopId] = useState<number | null>(null);

	// Handover form state
	const [cashAmount, setCashAmount] = useState<number>(0);
	const [onlineAmount, setOnlineAmount] = useState<number>(0);
	const [driverDiscount, setDriverDiscount] = useState<number>(0);
	const [driverDiscountReason, setDriverDiscountReason] = useState<string>("");
	const [driverExtraCharges, setDriverExtraCharges] = useState<number>(0);
	const [driverExtraChargesReason, setDriverExtraChargesReason] = useState<string>("");
	const [paymentDifferenceCategory, setPaymentDifferenceCategory] = useState<string>("");
	const [paymentDifferenceReason, setPaymentDifferenceReason] = useState<string>("");
	const [notes, setNotes] = useState("");
	const [billModalOpen, setBillModalOpen] = useState(false);
	const [extraModalOpen, setExtraModalOpen] = useState(false);
	const [selectedTruckItems, setSelectedTruckItems] = useState<
		Record<string, number>
	>({});
	const [items, setItems] = useState<OrderItemHandover[]>([]);

	// Order filtering & Search states
	const [selectedOrderFilter, setSelectedOrderFilter] = useState<
		number | "all" | "van_stock"
	>("all");
	const [searchQuery, setSearchQuery] = useState("");
	const [upiQrOpen, setUpiQrOpen] = useState(false);
	const [cashCounterOpen, setCashCounterOpen] = useState(false);
	const [deliveryProofUrl, setDeliveryProofUrl] = useState<string | null>(null);
	const [collapsedOrders, setCollapsedOrders] = useState<Record<string, boolean>>(
		{},
	);

	// Selective multi-order delivery: which orders are being handed over in this bill session
	const [selectedDeliveryOrderIds, setSelectedDeliveryOrderIds] = useState<
		Set<number>
	>(new Set());

	const routeStops = useMemo(() => {
		const rawStops =
			directRouteStops && directRouteStops.length > 0
				? directRouteStops
				: (dashboardData?.routeStops ?? []);
		// Filter out empty waypoints with no sales orders (0 rupees bills)
		return rawStops.filter((s: any) => {
			if (s.ordersCount > 0 || (s.orders && s.orders.length > 0)) return true;
			if (
				(Number(s.amountToCollect) || 0) > 0 ||
				(s.orderItems && s.orderItems.length > 0)
			)
				return true;
			if (s.status === "completed" || s.rawStatus === "delivered") return true;
			return false;
		});
	}, [directRouteStops, dashboardData?.routeStops]);
	const activeStop = routeStops.find((s) => s.id === handoverStopId) ?? null;

	const { data: vanStockData, refetch: refetchVanStock } =
		trpc.driver.getVanStock.useQuery(
			activeStop?.trip_id ? { trip_id: activeStop.trip_id } : undefined,
			{ staleTime: 300000, },
		);

	const availableVanItems = useMemo(() => {
		return vanStockData?.items || [];
	}, [vanStockData]);

	const searchParams = useSearchParams();
	const editStopIdParam =
		searchParams?.get("editStopId") || searchParams?.get("stopId");

	const [stopDateFilter, setStopDateFilter] = useState<string>("all");
	const [stopSearchQuery, setStopSearchQuery] = useState<string>("");
	// Default to "pending" so already handed over stops are automatically removed from live view!
	const [deliveryFilterTab, setDeliveryFilterTab] = useState<
		"pending" | "delivered" | "all"
	>("pending");

	// Auto open stop if redirected from Delivery History with editStopId/stopId
	useEffect(() => {
		if (editStopIdParam) {
			const targetId = Number(editStopIdParam);
			if (!Number.isNaN(targetId) && targetId > 0) {
				setDeliveryFilterTab("all");
				setHandoverStopId(targetId);
			}
		}
	}, [editStopIdParam]);

	// Initialize selectedDeliveryOrderIds when an active stop is selected
	useEffect(() => {
		if (activeStop) {
			const initialSelected = new Set<number>();
			if (activeStop.orders && activeStop.orders.length > 0) {
				for (const o of activeStop.orders) {
					initialSelected.add(o.id);
				}
			} else if (activeStop.orderIds && activeStop.orderIds.length > 0) {
				for (const oId of activeStop.orderIds) {
					initialSelected.add(oId);
				}
			} else if (typeof activeStop.orderId === "number") {
				initialSelected.add(activeStop.orderId);
			}
			setSelectedDeliveryOrderIds(initialSelected);
		}
	}, [activeStop?.id]);

	// Global pending vs delivered counts
	const totalPendingStops = useMemo(
		() =>
			routeStops.filter(
				(s) =>
					s.status !== "delivered" &&
					s.status !== "completed" &&
					s.status !== "failed",
			).length,
		[routeStops],
	);

	const totalDeliveredStops = useMemo(
		() =>
			routeStops.filter(
				(s) => s.status === "delivered" || s.status === "completed",
			).length,
		[routeStops],
	);

	// ── Date-wise Grouping of Delivery Stops ──────────────────────────────────
	const groupedStopsByDate = useMemo(() => {
		const map = new Map<string, RouteStop[]>();
		const todayStr = getTodayStr();
		const yestStr = getYesterdayStr();
		const tomStr = getTomorrowStr();

		const query = stopSearchQuery.trim().toLowerCase();

		for (const stop of routeStops) {
			if (query) {
				const matchName = stop.customerName?.toLowerCase().includes(query);
				const matchAddress = stop.address?.toLowerCase().includes(query);
				const matchPhone = stop.phone?.toLowerCase().includes(query);
				const matchOrderIdStr =
					typeof stop.orderId === "string"
						? stop.orderId.toLowerCase().includes(query)
						: false;
				const matchOrderIdsNum = stop.orderIds
					? stop.orderIds.some(
							(id) =>
								String(id).includes(query) ||
								`ord-${id}`.toLowerCase().includes(query),
						)
					: false;
				const matchStopId =
					String(stop.id).includes(query) ||
					`ord-${stop.id}`.toLowerCase().includes(query);
				const matchItems = stop.orderItems
					? stop.orderItems.some((it) => it.name?.toLowerCase().includes(query))
					: false;

				if (
					!matchName &&
					!matchAddress &&
					!matchPhone &&
					!matchOrderIdStr &&
					!matchOrderIdsNum &&
					!matchStopId &&
					!matchItems
				) {
					continue;
				}
			}

			let d = stop.date;
			if (!d && stop.created_at) {
				try {
					d = new Date(stop.created_at).toISOString().split("T")[0];
				} catch (e) {}
			}
			if (!d) {
				d = todayStr;
			}
			if (!map.has(d)) {
				map.set(d, []);
			}
			map.get(d)!.push(stop);
		}

		const sortedEntries = Array.from(map.entries()).sort(([dA], [dB]) =>
			dB.localeCompare(dA),
		);

		return sortedEntries
			.map(([dateKey, stops]) => {
				const isToday = dateKey === todayStr;
				const isYesterday = dateKey === yestStr;
				const isTomorrow = dateKey === tomStr;

				let title = formatDateDisplay(dateKey);
				let badgeLabel = dateKey;

				if (isToday) {
					title =
						locale === "hi"
							? "आज के डिलीवरी ऑर्डर्स (Today)"
							: "Today's Delivery Stops";
					badgeLabel = locale === "hi" ? "आज (Today)" : "Today";
				} else if (isYesterday) {
					title =
						locale === "hi"
							? "कल के ऑर्डर्स (Yesterday)"
							: "Yesterday's Delivery Stops";
					badgeLabel = locale === "hi" ? "कल (Yesterday)" : "Yesterday";
				} else if (isTomorrow) {
					title =
						locale === "hi"
							? "आने वाले कल के ऑर्डर्स (Tomorrow)"
							: "Tomorrow's Delivery Stops";
					badgeLabel = locale === "hi" ? "कल (Tomorrow)" : "Tomorrow";
				} else {
					title =
						locale === "hi"
							? `दिनांक: ${formatDateDisplay(dateKey)} के ऑर्डर्स`
							: `Delivery Stops - ${formatDateDisplay(dateKey)}`;
					badgeLabel = formatDateDisplay(dateKey);
				}

				const pendingStops = stops.filter(
					(s) =>
						s.status !== "delivered" &&
						s.status !== "completed" &&
						s.status !== "failed",
				);
				const deliveredStops = stops.filter(
					(s) => s.status === "delivered" || s.status === "completed",
				);
				const pendingCount = pendingStops.length;
				const deliveredCount = deliveredStops.length;

				// Filter stops by selected tab:
				// "pending" (DEFAULT): Hides already handed over stops completely from Live Delivery & Bills!
				// "delivered": Shows only handed over stops
				// "all": Shows all stops
				const visibleStops =
					deliveryFilterTab === "pending"
						? pendingStops
						: deliveryFilterTab === "delivered"
							? deliveredStops
							: stops;

				const dateTotalAmount = visibleStops.reduce(
					(sum, s) => sum + (s.amountToCollect || 0),
					0,
				);

				return {
					dateKey,
					title,
					badgeLabel,
					isToday,
					isYesterday,
					isTomorrow,
					stops: visibleStops,
					allStops: stops,
					pendingCount,
					deliveredCount,
					dateTotalAmount,
				};
			})
			.filter((group) => {
				// If viewing in pending mode, hide date group entirely if it has 0 pending stops
				if (deliveryFilterTab === "pending" && group.pendingCount === 0) {
					return false;
				}
				// If viewing in delivered mode, hide date group if it has 0 delivered stops
				if (deliveryFilterTab === "delivered" && group.deliveredCount === 0) {
					return false;
				}

				if (stopDateFilter === "all") return true;
				if (stopDateFilter === "today") return group.isToday;
				if (stopDateFilter === "yesterday") return group.isYesterday;
				if (stopDateFilter === "earlier")
					return !group.isToday && !group.isYesterday && !group.isTomorrow;
				return group.dateKey === stopDateFilter;
			});
	}, [
		routeStops,
		stopDateFilter,
		stopSearchQuery,
		deliveryFilterTab,
		locale,
	]);

	// ── Active Stop Orders List ────────────────────────────────────────────────
	const activeOrdersList = useMemo(() => {
		if (!activeStop) return [];

		// If activeStop has an orders array from backend
		if (activeStop.orders && activeStop.orders.length > 0) {
			return activeStop.orders.map((ord: any) => {
				const isDeliverySelected =
					selectedDeliveryOrderIds.size === 0 ||
					selectedDeliveryOrderIds.has(ord.id);
				const ordItems = items.filter((it) => it.order_id === ord.id);
				const ordDeliveredTotal = isDeliverySelected
					? ordItems.reduce(
							(sum, it) =>
								sum + (it.checked ? (Number(it.deliveredQty) || 0) * Number(it.price || 0) : 0),
							0,
						)
					: 0;
				const ordOriginalTotal = ordItems.reduce(
					(sum, it) => sum + (Number(it.originalQty) || 0) * Number(it.price || 0),
					0,
				);
				const allChecked =
					ordItems.length > 0 && ordItems.every((it) => it.checked);
				const checkedCount = ordItems.filter((it) => it.checked).length;
				return {
					id: ord.id,
					orderIdStr: `ORD-${ord.id}`,
					status: ord.status,
					itemsCount: ordItems.length,
					deliveredTotal: ordDeliveredTotal,
					originalTotal: ordOriginalTotal || ord.total_amount,
					discountAmount: Number(ord.discount_amount || 0),
					discountReason: ord.discount_reason || null,
					allChecked,
					checkedCount,
					isDeliverySelected,
					items: ordItems,
				};
			});
		}

		// Fallback: group items by order_id if present
		const groupedMap = new Map<number, OrderItemHandover[]>();
		for (const item of items) {
			if (item.order_id) {
				if (!groupedMap.has(item.order_id)) {
					groupedMap.set(item.order_id, []);
				}
				groupedMap.get(item.order_id)!.push(item);
			}
		}

		if (groupedMap.size > 0) {
			return Array.from(groupedMap.entries()).map(([ordId, ordItems]) => {
				const isDeliverySelected =
					selectedDeliveryOrderIds.size === 0 ||
					selectedDeliveryOrderIds.has(ordId);
				const ordDeliveredTotal = isDeliverySelected
					? ordItems.reduce(
							(sum, it) =>
								sum + (it.checked ? (Number(it.deliveredQty) || 0) * Number(it.price || 0) : 0),
							0,
						)
					: 0;
				const ordOriginalTotal = ordItems.reduce(
					(sum, it) => sum + (Number(it.originalQty) || 0) * Number(it.price || 0),
					0,
				);
				return {
					id: ordId,
					orderIdStr: `ORD-${ordId}`,
					status: "in_transit",
					itemsCount: ordItems.length,
					deliveredTotal: ordDeliveredTotal,
					originalTotal: ordOriginalTotal,
					allChecked:
						ordItems.length > 0 && ordItems.every((it) => it.checked),
					checkedCount: ordItems.filter((it) => it.checked).length,
					isDeliverySelected,
					items: ordItems,
				};
			});
		}

		// Single order fallback
		const fallbackId = activeStop.orderId || activeStop.id;
		const ordDeliveredTotal = items.reduce(
			(sum, it) =>
				sum + (it.checked ? (Number(it.deliveredQty) || 0) * Number(it.price || 0) : 0),
			0,
		);
		const ordOriginalTotal = items.reduce(
			(sum, it) => sum + (Number(it.originalQty) || 0) * Number(it.price || 0),
			0,
		);
		return [
			{
				id: typeof fallbackId === "number" ? fallbackId : 1,
				orderIdStr: String(fallbackId).startsWith("ORD-")
					? String(fallbackId)
					: `ORD-${fallbackId}`,
				status: activeStop.rawStatus || "in_transit",
				itemsCount: items.length,
				deliveredTotal: ordDeliveredTotal,
				originalTotal: ordOriginalTotal,
				allChecked: items.length > 0 && items.every((it) => it.checked),
				checkedCount: items.filter((it) => it.checked).length,
				isDeliverySelected: true,
				items: items,
			},
		];
	}, [activeStop, items, selectedDeliveryOrderIds]);

	// Filtered items that belong strictly to the active orders selected for delivery in this bill
	const activeHandoverItems = useMemo(() => {
		return items.filter((it) => {
			if (it.isVanStock || !it.order_id) return true;
			if (selectedDeliveryOrderIds.size === 0) return true;
			return selectedDeliveryOrderIds.has(it.order_id);
		});
	}, [items, selectedDeliveryOrderIds]);

	const vanStockItemsCount = useMemo(
		() => items.filter((i) => i.isVanStock).length,
		[items],
	);
	const vanStockDeliveredTotal = useMemo(
		() =>
			items
				.filter((i) => i.isVanStock)
				.reduce(
					(sum, it) =>
						sum + (it.checked ? (Number(it.deliveredQty) || 0) * Number(it.price || 0) : 0),
					0,
				),
		[items],
	);

	// ── Filtered items based on Order Tab + Search ────────────────────────────
	const filteredItems = useMemo(() => {
		return items.filter((item) => {
			// Order pill filter
			if (selectedOrderFilter === "van_stock") {
				if (!item.isVanStock) return false;
			} else if (selectedOrderFilter !== "all") {
				if (item.order_id !== selectedOrderFilter) return false;
			}

			// Text search filter
			if (searchQuery.trim()) {
				const q = searchQuery.toLowerCase().trim();
				const matchName = item.name.toLowerCase().includes(q);
				const matchOrderId = item.order_id
					? String(item.order_id).includes(q) ||
						`ord-${item.order_id}`.includes(q)
					: false;
				const matchReason = item.returnReason
					? item.returnReason.toLowerCase().includes(q)
					: false;
				if (!matchName && !matchOrderId && !matchReason) return false;
			}

			return true;
		});
	}, [items, selectedOrderFilter, searchQuery]);

	// ── Grouped Sections for Order-Wise Display ────────────────────────────────
	const groupedItemsByOrder = useMemo(() => {
		const groups: Array<{
			orderIdKey: string;
			orderIdNumeric?: number;
			orderTitle: string;
			orderBadge: string;
			orderTotal: number;
			items: OrderItemHandover[];
			allChecked: boolean;
			checkedCount: number;
		}> = [];

		if (selectedOrderFilter !== "all") {
			const isVan = selectedOrderFilter === "van_stock";
			const title = isVan
				? locale === "hi"
					? "अतिरिक्त वैन स्टॉक सामान (Van Stock)"
					: "Van Stock Additions"
				: `Order #${
						typeof selectedOrderFilter === "number"
							? `ORD-${selectedOrderFilter}`
							: selectedOrderFilter
					}`;
			const isOrderDeliverySelected =
				typeof selectedOrderFilter === "number"
					? selectedDeliveryOrderIds.size === 0 ||
						selectedDeliveryOrderIds.has(selectedOrderFilter)
					: true;
			const total = filteredItems.reduce(
				(sum, it) =>
					sum + (it.checked ? (Number(it.deliveredQty) || 0) * Number(it.price || 0) : 0),
				0,
			);
			const expectedTotal = filteredItems.reduce(
				(sum, it) => sum + (Number(it.originalQty) || 0) * Number(it.price || 0),
				0,
			);
			groups.push({
				orderIdKey: String(selectedOrderFilter),
				orderIdNumeric: isVan ? undefined : Number(selectedOrderFilter),
				orderTitle: title,
				orderBadge: isVan ? "Van Stock" : `ORD-${selectedOrderFilter}`,
				orderTotal: total,
				expectedTotal,
				isOrderDeliverySelected,
				items: filteredItems,
				allChecked:
					filteredItems.length > 0 &&
					filteredItems.every((it) => it.checked),
				checkedCount: filteredItems.filter((it) => it.checked).length,
			});
			return groups;
		}

		// Group by order_id
		const orderMap = new Map<number, OrderItemHandover[]>();
		const vanStockList: OrderItemHandover[] = [];
		const otherList: OrderItemHandover[] = [];

		for (const item of filteredItems) {
			if (item.isVanStock) {
				vanStockList.push(item);
			} else if (item.order_id) {
				if (!orderMap.has(item.order_id)) {
					orderMap.set(item.order_id, []);
				}
				orderMap.get(item.order_id)!.push(item);
			} else {
				otherList.push(item);
			}
		}

		for (const [ordId, ordItems] of orderMap.entries()) {
			const isOrderDeliverySelected =
				selectedDeliveryOrderIds.size === 0 ||
				selectedDeliveryOrderIds.has(ordId);
			const total = ordItems.reduce(
				(sum, it) =>
					sum + (it.checked ? (Number(it.deliveredQty) || 0) * Number(it.price || 0) : 0),
				0,
			);
			const expectedTotal = ordItems.reduce(
				(sum, it) => sum + (Number(it.originalQty) || 0) * Number(it.price || 0),
				0,
			);
			groups.push({
				orderIdKey: `ord-${ordId}`,
				orderIdNumeric: ordId,
				orderTitle: `Order #ORD-${ordId}`,
				orderBadge: `ORD-${ordId}`,
				orderTotal: total,
				expectedTotal,
				isOrderDeliverySelected,
				items: ordItems,
				allChecked:
					ordItems.length > 0 && ordItems.every((it) => it.checked),
				checkedCount: ordItems.filter((it) => it.checked).length,
			});
		}

		if (vanStockList.length > 0) {
			const total = vanStockList.reduce(
				(sum, it) =>
					sum + (it.checked ? (Number(it.deliveredQty) || 0) * Number(it.price || 0) : 0),
				0,
			);
			groups.push({
				orderIdKey: "van_stock",
				orderTitle:
					locale === "hi"
						? "अतिरिक्त वैन स्टॉक सामान (Van Stock)"
						: "Van Stock Additions",
				orderBadge: "Van Stock",
				orderTotal: total,
				expectedTotal: total,
				isOrderDeliverySelected: true,
				items: vanStockList,
				allChecked:
					vanStockList.length > 0 &&
					vanStockList.every((it) => it.checked),
				checkedCount: vanStockList.filter((it) => it.checked).length,
			});
		}

		if (otherList.length > 0) {
			const total = otherList.reduce(
				(sum, it) =>
					sum + (it.checked ? (Number(it.deliveredQty) || 0) * Number(it.price || 0) : 0),
				0,
			);
			groups.push({
				orderIdKey: "other",
				orderTitle: `${activeStop?.customerName || "Customer"} Items`,
				orderBadge: "Items",
				orderTotal: total,
				expectedTotal: total,
				isOrderDeliverySelected: true,
				items: otherList,
				allChecked:
					otherList.length > 0 && otherList.every((it) => it.checked),
				checkedCount: otherList.filter((it) => it.checked).length,
			});
		}

		return groups;
	}, [filteredItems, selectedOrderFilter, activeStop, locale]);

	// ── Van stock helpers ──────────────────────────────────────────────────────

	const toggleTruckItem = (id: string | number) => {
		setSelectedTruckItems((prev) => {
			const key = String(id);
			const copy = { ...prev };
			if (copy[key]) {
				delete copy[key];
			} else {
				copy[key] = 1;
			}
			return copy;
		});
	};

	const updateTruckItemQty = (id: string | number, delta: number) => {
		setSelectedTruckItems((prev) => {
			const key = String(id);
			const current = prev[key] || 0;
			const truckItem = availableVanItems.find((t) => String(t.id) === key);
			const maxQty = truckItem?.availableQty || 999;
			const raw = current + delta;
			const next = Math.min(maxQty, Math.max(0.1, Math.round(raw * 1000) / 1000));
			return { ...prev, [key]: next };
		});
	};

	const handleAddMultipleTruckItemsToBill = () => {
		const newEntries: OrderItemHandover[] = [];
		for (const [idStr, qty] of Object.entries(selectedTruckItems)) {
			const truckItem = availableVanItems.find((t) => String(t.id) === idStr);
			if (truckItem && qty > 0) {
				const isReturn = truckItem.source === "customer_return";
				newEntries.push({
					id: Date.now() + Math.floor(Math.random() * 10000),
					product_id: truckItem.product_id
						? Number(truckItem.product_id)
						: undefined,
					order_id: null,
					isVanStock: true,
					name: isReturn
						? `${truckItem.name} (Van Stock - Returned)`
						: `${truckItem.name} (Van Stock)`,
					originalQty: qty,
					deliveredQty: qty,
					returnedQty: 0,
					price: Number(truckItem.price) || 0,
					checked: true,
				});
			}
		}
		if (newEntries.length === 0) {
			toast.error(
				locale === "hi"
					? "कृपया कम से कम एक सामान चुनें"
					: "Please select at least one item to add.",
			);
			return;
		}
		setItems((prev) => [...prev, ...newEntries]);
		toast.success(
			locale === "hi"
				? `वैन स्टॉक से ${newEntries.length} सामान ग्राहक बिल में जोड़े गए!`
				: `Added ${newEntries.length} items from Van Stock to customer bill!`,
		);
		setExtraModalOpen(false);
		setSelectedTruckItems({});
	};

	// ── Item inspection helpers ────────────────────────────────────────────────

	const handleQtyChange = (id: number, delta: number) => {
		setItems((prev) =>
			prev.map((item) => {
				if (item.id === id) {
					const raw = item.deliveredQty + delta;
					const newDelivered = Math.max(
						0,
						Math.min(item.originalQty, Math.round(raw * 1000) / 1000),
					);
					const newReturned = Math.max(
						0,
						Math.round((item.originalQty - newDelivered) * 1000) / 1000,
					);
					const nextChecked = newDelivered > 0;
					return {
						...item,
						checked: nextChecked,
						deliveredQty: newDelivered,
						returnedQty: newReturned,
						returnReason:
							newReturned > 0
								? item.returnReason ||
									(locale === "hi"
										? "ग्राहक ने लेने से मना किया (वैन स्टॉक में रहेगा)"
										: "Customer refused / unselected (stays in van stock)")
								: "",
					};
				}
				return item;
			}),
		);
	};

	const handleDirectQtyChange = (id: number, rawVal: number | string) => {
		setItems((prev) =>
			prev.map((item) => {
				if (item.id === id) {
					const num = typeof rawVal === "number" ? rawVal : parseFloat(rawVal);
					if (isNaN(num) || num <= 0) {
						const newReturned = item.originalQty;
						return {
							...item,
							checked: false,
							deliveredQty: 0,
							returnedQty: newReturned,
							returnReason:
								item.returnReason ||
								(locale === "hi"
									? "ग्राहक ने लेने से मना किया (वैन स्टॉक में रहेगा)"
									: "Customer refused / unselected (stays in van stock)"),
						};
					}
					const clamped = Math.min(item.originalQty, Math.max(0, num));
					const newDelivered = Math.round(clamped * 1000) / 1000;
					const newReturned = Math.max(
						0,
						Math.round((item.originalQty - newDelivered) * 1000) / 1000,
					);
					const nextChecked = newDelivered > 0;
					return {
						...item,
						checked: nextChecked,
						deliveredQty: newDelivered,
						returnedQty: newReturned,
						returnReason:
							newReturned > 0
								? item.returnReason ||
									(locale === "hi"
										? "ग्राहक ने लेने से मना किया (वैन स्टॉक में रहेगा)"
										: "Customer refused / unselected (stays in van stock)")
								: "",
					};
				}
				return item;
			}),
		);
	};

	const handleReasonChange = (id: number, reason: string) => {
		setItems((prev) =>
			prev.map((item) =>
				item.id === id ? { ...item, returnReason: reason } : item,
			),
		);
	};

	const handleToggleCheck = (id: number) => {
		setItems((prev) =>
			prev.map((item) => {
				if (item.id === id) {
					const nextChecked = !item.checked;
					const newDelivered = nextChecked ? item.originalQty : 0;
					const newReturned = nextChecked ? 0 : item.originalQty;
					return {
						...item,
						checked: nextChecked,
						deliveredQty: newDelivered,
						returnedQty: newReturned,
						returnReason: nextChecked
							? ""
							: item.returnReason ||
								(locale === "hi"
									? "ग्राहक ने लेने से मना किया (वैन स्टॉक में रहेगा)"
									: "Customer refused / unselected (stays in van stock)"),
					};
				}
				return item;
			}),
		);
	};

	const handleToggleAllChecks = () => {
		const targetList = filteredItems;
		const allTargetChecked =
			targetList.length > 0 && targetList.every((i) => i.checked);
		const nextChecked = !allTargetChecked;
		const targetIds = new Set(targetList.map((i) => i.id));
		setItems((prev) =>
			prev.map((item) => {
				if (targetIds.has(item.id)) {
					const newDelivered = nextChecked ? item.originalQty : 0;
					const newReturned = nextChecked ? 0 : item.originalQty;
					return {
						...item,
						checked: nextChecked,
						deliveredQty: newDelivered,
						returnedQty: newReturned,
						returnReason: nextChecked
							? ""
							: item.returnReason ||
								(locale === "hi"
									? "ग्राहक ने लेने से मना किया (वैन स्टॉक में रहेगा)"
									: "Customer refused / unselected (stays in van stock)"),
					};
				}
				return item;
			}),
		);
	};

	const handleToggleGroupChecks = (groupKey: string) => {
		const group = groupedItemsByOrder.find((g) => g.orderIdKey === groupKey);
		if (!group) return;
		const nextChecked = !group.allChecked;
		const groupItemIds = new Set(group.items.map((i) => i.id));
		setItems((prev) =>
			prev.map((item) => {
				if (groupItemIds.has(item.id)) {
					const newDelivered = nextChecked ? item.originalQty : 0;
					const newReturned = nextChecked ? 0 : item.originalQty;
					return {
						...item,
						checked: nextChecked,
						deliveredQty: newDelivered,
						returnedQty: newReturned,
						returnReason: nextChecked
							? ""
							: item.returnReason ||
								(locale === "hi"
									? "ग्राहक ने लेने से मना किया (वैन स्टॉक में रहेगा)"
									: "Customer refused / unselected (stays in van stock)"),
					};
				}
				return item;
			}),
		);
	};

	const handleToggleOrderDelivery = (orderId: number) => {
		setSelectedDeliveryOrderIds((prev) => {
			const next = new Set(prev);
			const willInclude = !next.has(orderId);
			if (willInclude) {
				next.add(orderId);
				setItems((prevItems) =>
					prevItems.map((it) =>
						it.order_id === orderId
							? {
									...it,
									checked: true,
									deliveredQty: it.originalQty,
									returnedQty: 0,
									returnReason: "",
								}
							: it,
					),
				);
				toast.success(
					locale === "hi"
						? `ऑर्डर #ORD-${orderId} इस डिलीवरी में शामिल किया गया!`
						: `Order #ORD-${orderId} included in this delivery!`,
				);
			} else {
				next.delete(orderId);
				setItems((prevItems) =>
					prevItems.map((it) =>
						it.order_id === orderId
							? { ...it, checked: false, returnReason: "" }
							: it,
					),
				);
				toast.info(
					locale === "hi"
						? `ऑर्डर #ORD-${orderId} बाद में डिलीवरी के लिए रखा गया है (लंबित रहेगा)`
						: `Order #ORD-${orderId} deferred for later delivery (stays pending)`,
				);
			}
			return next;
		});
	};

	const toggleCollapseOrder = (groupKey: string) => {
		setCollapsedOrders((prev) => ({
			...prev,
			[groupKey]: !prev[groupKey],
		}));
	};

	// ── Bill calculations ──────────────────────────────────────────────────────

	const originalTotal = useMemo(
		() =>
			activeHandoverItems.reduce(
				(acc, item) =>
					acc + (Number(item.originalQty) || 0) * Number(item.price || 0),
				0,
			),
		[activeHandoverItems],
	);

	const subtotal = useMemo(
		() =>
			activeHandoverItems.reduce(
				(acc, item) =>
					acc +
					(item.checked
						? (Number(item.deliveredQty) || 0) * Number(item.price || 0)
						: 0),
				0,
			),
		[activeHandoverItems],
	);

	const totalReturnedValue = useMemo(
		() =>
			activeHandoverItems.reduce(
				(acc, item) =>
					acc +
					(!item.checked
						? (Number(item.originalQty) || 0) * Number(item.price || 0)
						: (Number(item.returnedQty) || 0) * Number(item.price || 0)),
				0,
			),
		[activeHandoverItems],
	);

	// Total discount configured on the selected order(s) initially
	const billDiscount = useMemo(() => {
		if (!activeStop) return 0;
		const selectedOrders = (activeStop.orders || []).filter(
			(o: any) =>
				selectedDeliveryOrderIds.size === 0 ||
				selectedDeliveryOrderIds.has(o.id),
		);
		const ordersDiscount = selectedOrders.reduce(
			(sum: number, o: any) => sum + (Number(o.discount_amount) || 0),
			0,
		);
		if (ordersDiscount > 0) return ordersDiscount;
		if (
			activeStop.discountAmount &&
			activeStop.discountAmount > 0 &&
			selectedOrders.length === (activeStop.orders || []).length
		) {
			return activeStop.discountAmount;
		}
		return 0;
	}, [activeStop, selectedDeliveryOrderIds]);

	const discountReasonText = useMemo(() => {
		if (!activeStop) return "";
		const selectedOrders = (activeStop.orders || []).filter(
			(o: any) =>
				selectedDeliveryOrderIds.size === 0 ||
				selectedDeliveryOrderIds.has(o.id),
		);
		const reasons = selectedOrders
			.map((o: any) => o.discount_reason)
			.filter(Boolean);
		if (reasons.length > 0) return Array.from(new Set(reasons)).join("; ");
		if (selectedOrders.length === (activeStop.orders || []).length) {
			return activeStop.discountReason || "";
		}
		return "";
	}, [activeStop, selectedDeliveryOrderIds]);

	// Combined effective discount (order discount + driver doorstep discount)
	const totalEffectiveDiscount = useMemo(() => {
		return billDiscount + (Number(driverDiscount) || 0);
	}, [billDiscount, driverDiscount]);

	const effectiveDiscountReason = useMemo(() => {
		const parts: string[] = [];
		if (billDiscount > 0 && discountReasonText) {
			parts.push(discountReasonText);
		}
		if (driverDiscount > 0 && driverDiscountReason.trim()) {
			parts.push(`Doorstep: ${driverDiscountReason.trim()}`);
		}
		return parts.join("; ") || driverDiscountReason || discountReasonText || "";
	}, [billDiscount, discountReasonText, driverDiscount, driverDiscountReason]);

	const totalEffectiveExtraCharges = useMemo(() => {
		return Number(driverExtraCharges) || 0;
	}, [driverExtraCharges]);

	const effectiveExtraChargesReason = useMemo(() => {
		return driverExtraChargesReason.trim() || "";
	}, [driverExtraChargesReason]);

	const finalTotal = useMemo(() => {
		let baseTotal = 0;
		// When all items delivered with no returns or van stock additions
		const isAllOrdersSelected =
			!activeStop?.orders ||
			activeStop.orders.length <= 1 ||
			activeStop.orders.every((o: any) => selectedDeliveryOrderIds.has(o.id));

		if (
			totalReturnedValue === 0 &&
			vanStockDeliveredTotal === 0 &&
			isAllOrdersSelected &&
			activeStop?.amountToCollect !== undefined &&
			activeStop.amountToCollect > 0
		) {
			baseTotal = activeStop.amountToCollect;
			if (driverDiscount > 0) {
				baseTotal = Math.max(0, baseTotal - Number(driverDiscount));
			}
		} else {
			// Calculate from delivered subtotal minus total discount
			baseTotal = Math.max(0, subtotal - totalEffectiveDiscount);
		}
		const raw = Math.max(0, baseTotal + totalEffectiveExtraCharges);
		return Math.round(raw * 100) / 100;
	}, [
		activeStop,
		totalReturnedValue,
		vanStockDeliveredTotal,
		subtotal,
		billDiscount,
		driverDiscount,
		totalEffectiveDiscount,
		totalEffectiveExtraCharges,
		selectedDeliveryOrderIds,
	]);
	const remainingBalance = finalTotal - (cashAmount + onlineAmount);

	const handleQuickFillPayment = (
		type: "fullCash" | "fullOnline" | "halfSplit",
	) => {
		if (type === "fullCash") {
			setCashAmount(finalTotal);
			setOnlineAmount(0);
		} else if (type === "fullOnline") {
			setCashAmount(0);
			setOnlineAmount(finalTotal);
		} else {
			const half = Math.round((finalTotal / 2) * 100) / 100;
			setCashAmount(half);
			setOnlineAmount(Math.round((finalTotal - half) * 100) / 100);
		}
	};

	const handleCashChange = (valStr: string) => {
		if (valStr === "") {
			setCashAmount(0);
			return;
		}
		const enteredCash = Number(valStr);
		if (Number.isNaN(enteredCash) || enteredCash < 0) {
			setCashAmount(0);
			return;
		}
		setCashAmount(enteredCash);
	};

	const handleOnlineChange = (valStr: string) => {
		if (valStr === "") {
			setOnlineAmount(0);
			return;
		}
		const enteredOnline = Number(valStr);
		if (Number.isNaN(enteredOnline) || enteredOnline < 0) {
			setOnlineAmount(0);
			return;
		}
		setOnlineAmount(enteredOnline);
	};

	// ── Submit handover ────────────────────────────────────────────────────────

	const handleSubmitHandover = () => {
		if (driverDiscount > 0 && !driverDiscountReason.trim()) {
			toast.error(
				locale === "hi"
					? "छूट जोड़ने के लिए पहले छूट का कारण (Discount Reason) भरना अनिवार्य है!"
					: "Please enter the reason for discount first before completing handover!",
			);
			return;
		}

		if (driverExtraCharges > 0 && !driverExtraChargesReason.trim()) {
			toast.error(
				locale === "hi"
					? "अतिरिक्त शुल्क जोड़ने के लिए पहले शुल्क का कारण (Charge Reason) भरना अनिवार्य है!"
					: "Please enter the reason for additional charge first before completing handover!",
			);
			return;
		}

		// Check payment difference
		const totalCollected = Number(cashAmount || 0) + Number(onlineAmount || 0);
		const diff = Math.round((finalTotal - totalCollected) * 100) / 100;
		if (Math.abs(diff) > 0.01 && !paymentDifferenceReason.trim()) {
			toast.error(
				locale === "hi"
					? diff > 0
						? "भुगतान में बकाया (कम राशि) है। कृपया इसका कारण अवश्य दर्ज करें!"
						: "भुगतान में अतिरिक्त (Advance) राशि है। कृपया इसका कारण अवश्य दर्ज करें!"
					: diff > 0
						? "Short payment detected. Please provide a mandatory reason for pending balance!"
						: "Extra advance payment detected. Please provide a mandatory reason for advance credit!",
			);
			return;
		}

		const activeSelectedOrderIds =
			activeOrdersList.length > 0 && selectedDeliveryOrderIds.size > 0
				? Array.from(selectedDeliveryOrderIds)
				: activeStop?.orders?.map((o: any) => o.id) || [];

		if (activeOrdersList.length > 0 && activeSelectedOrderIds.length === 0) {
			toast.error(
				locale === "hi"
					? "कृपया कम से कम एक ऑर्डर डिलीवरी के लिए चुनें!"
					: "Please select at least one order to deliver!",
			);
			return;
		}

		// Items returned or unselected from ACTIVE orders automatically go into driver's vehicle van stock
		const returnsList = activeHandoverItems
			.filter((i) => !i.checked || (Number(i.returnedQty) || 0) > 0)
			.map((i) => ({
				id: Number(i.id),
				product_id: i.product_id ? Number(i.product_id) : undefined,
				name: String(i.name || ""),
				qty: !i.checked
					? (Number(i.originalQty) || Number(i.returnedQty) || 1)
					: (Number(i.returnedQty) || 0),
				price: Number(i.price) || 0,
				reason:
					i.returnReason ||
					(locale === "hi"
						? "ग्राहक ने लेने से मना किया (वैन स्टॉक में रहेगा)"
						: "Customer refused / unselected (stays in van stock)"),
			}));

		// Only checked and accepted items from ACTIVE orders are billed to the customer
		const deliveredList = activeHandoverItems
			.filter((i) => Boolean(i.checked) && (Number(i.deliveredQty) || 0) > 0)
			.map((i) => ({
				id: Number(i.id),
				product_id: i.product_id ? Number(i.product_id) : undefined,
				name: String(i.name || ""),
				qty: Number(i.deliveredQty) || 0,
				price: Number(i.price) || 0,
				isVanStock: Boolean(i.isVanStock),
			}));

		submitHandover.mutate({
			trip_id: activeStop?.trip_id || 1,
			stop_id: activeStop?.id || 1,
			order_id:
				activeSelectedOrderIds[0] ||
				activeStop?.orders?.[0]?.id ||
				(typeof activeStop?.orderId === "number"
					? activeStop.orderId
					: undefined),
			selected_order_ids: activeSelectedOrderIds,
			cashAmount: Number(cashAmount) || 0,
			onlineAmount: Number(onlineAmount) || 0,
			discountAmount: totalEffectiveDiscount,
			discountReason: effectiveDiscountReason || undefined,
			extraCharges: totalEffectiveExtraCharges,
			extraChargesReason: effectiveExtraChargesReason || undefined,
			invoiceTotal: finalTotal,
			balanceDifference: diff,
			paymentDifferenceReason: paymentDifferenceReason.trim() || undefined,
			paymentDifferenceCategory: paymentDifferenceCategory || undefined,
			deliveryNotes: notes,
			damagedOrReturnedItems: returnsList,
			deliveredItems: deliveredList,
		});
	};

	// ── Done: advance to next pending stop or go back to list ─────────────────

	const handleDoneBill = () => {
		setBillModalOpen(false);
		setDriverDiscount(0);
		setDriverDiscountReason("");
		setDriverExtraCharges(0);
		setDriverExtraChargesReason("");
		setCashAmount(0);
		setOnlineAmount(0);
		setPaymentDifferenceCategory("");
		setPaymentDifferenceReason("");
		setNotes("");
		const remainingPending = routeStops.filter(
			(s) =>
				s.id !== activeStop?.id &&
				s.status !== "completed" &&
				s.status !== "delivered",
		);
		if (remainingPending.length > 0) {
			const nextStop = remainingPending[0];
			if (nextStop && nextStop.orderItems && nextStop.orderItems.length > 0) {
				setItems(
					nextStop.orderItems.map((oi: any) => {
						const isChecked =
							oi.checked !== undefined ? Boolean(oi.checked) : true;
						const origQty = Number(oi.qty) || 0;
						const delQty = isChecked ? origQty : 0;
						const retQty = isChecked ? 0 : origQty;
						return {
							id: oi.id,
							order_id:
								oi.order_id ??
								(nextStop.orders && nextStop.orders.length === 1
									? nextStop.orders[0].id
									: null),
							product_id: oi.product_id,
							name: oi.name,
							originalQty: origQty,
							deliveredQty: delQty,
							returnedQty: retQty,
							price: Number(oi.price || 0),
							checked: isChecked,
							isVanStock: false,
							returnReason: isChecked
								? ""
								: (locale === "hi"
									? "ग्राहक ने लेने से मना किया (वैन स्टॉक में रहेगा)"
									: "Customer refused / unselected (stays in van stock)"),
						};
					}),
				);
			} else {
				setItems([]);
			}
			setSelectedOrderFilter("all");
			setSearchQuery("");
			setHandoverStopId(nextStop.id);
			toast.success(
				locale === "hi"
					? `${activeStop?.customerName || "ग्राहक"} की डिलीवरी पूरी हुई! अगला स्टॉप: ${nextStop.customerName}`
					: `Completed delivery for ${activeStop?.customerName || "Customer"}. Opening next stop: ${nextStop.customerName}!`,
			);
		} else {
			setHandoverStopId(null);
			toast.success(
				locale === "hi"
					? "इस ट्रिप के सभी डिलीवरी स्टॉप्स सफलतापूर्वक पूरे हो गए!"
					: "All delivery stops on this trip completed successfully!",
				{ duration: 5000 },
			);
		}
		refetch();
	};

	// ── Open handover for a stop ───────────────────────────────────────────────

	const handleOpenHandover = (stopId: number) => {
		setCashAmount(0);
		setOnlineAmount(0);
		setDriverDiscount(0);
		setDriverDiscountReason("");
		setDriverExtraCharges(0);
		setDriverExtraChargesReason("");
		setPaymentDifferenceCategory("");
		setPaymentDifferenceReason("");
		setNotes("");
		setSelectedOrderFilter("all");
		setSearchQuery("");
		const targetStop = routeStops.find((s) => s.id === stopId);
		if (targetStop) {
			const initialSelected = new Set<number>();
			if (targetStop.orders && targetStop.orders.length > 0) {
				for (const o of targetStop.orders) {
					initialSelected.add(o.id);
				}
			} else if (targetStop.orderIds && targetStop.orderIds.length > 0) {
				for (const oId of targetStop.orderIds) {
					initialSelected.add(oId);
				}
			} else if (typeof targetStop.orderId === "number") {
				initialSelected.add(targetStop.orderId);
			}
			setSelectedDeliveryOrderIds(initialSelected);
		}
		if (targetStop && targetStop.orderItems && targetStop.orderItems.length > 0) {
			setItems(
				targetStop.orderItems.map((oi: any) => {
					const isChecked =
						oi.checked !== undefined ? Boolean(oi.checked) : true;
					const origQty = Number(oi.qty) || 0;
					const delQty = isChecked ? origQty : 0;
					const retQty = isChecked ? 0 : origQty;
					return {
						id: oi.id,
						order_id:
							oi.order_id ??
							(targetStop.orders && targetStop.orders.length === 1
								? targetStop.orders[0].id
								: null),
						product_id: oi.product_id,
						name: oi.name,
						originalQty: origQty,
						deliveredQty: delQty,
						returnedQty: retQty,
						price: Number(oi.price || 0),
						checked: isChecked,
						isVanStock: false,
						returnReason: isChecked
							? ""
							: (locale === "hi"
								? "ग्राहक ने लेने से मना किया (वैन स्टॉक में रहेगा)"
								: "Customer refused / unselected (stays in van stock)"),
					};
				}),
			);
		} else {
			setItems([]);
		}
		setHandoverStopId(stopId);
	};

	// ─────────────────────────────────────────────────────────────────────────
	// RENDER
	// ─────────────────────────────────────────────────────────────────────────

	return (
		<div className="min-h-screen bg-gray-50/50 p-4 md:p-6 dark:bg-gray-900">
			<div className="mx-auto max-w-6xl space-y-6">
				{/* ── Top Bar ─────────────────────────────────────────────────── */}
				<div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
					<div className="flex items-center space-x-3">
						{handoverStopId !== null ? (
							<Button
								variant="outline"
								size="icon"
								onClick={() => setHandoverStopId(null)}
								className="h-9 w-9 rounded-xl shadow-xs"
							>
								<ArrowLeft className="h-4 w-4" />
							</Button>
						) : (
							<Link href="/driver">
								<Button variant="outline" size="icon" className="h-9 w-9 rounded-xl shadow-xs">
									<ArrowLeft className="h-4 w-4" />
								</Button>
							</Link>
						)}
						<div>
							<h1 className="font-bold text-xl sm:text-2xl text-gray-900 tracking-tight dark:text-white flex items-center gap-2">
								{handoverStopId !== null
									? (locale === "hi" ? "हैंडओवर एवं लाइव बिलिंग" : "Handover & Live Billing")
									: t("driver.deliveryStops")}
							</h1>
							<p className="text-gray-500 text-xs sm:text-sm dark:text-gray-400 flex items-center gap-2">
								{handoverStopId !== null ? (
									<>
										<span className="font-medium text-gray-800 dark:text-gray-200">
											{locale === "hi" ? "ग्राहक का नाम" : "Customer Name"}:{" "}
											<span className="font-bold text-blue-600 dark:text-blue-400">
												{activeStop?.customerName || "—"}
											</span>
										</span>
										<span>•</span>
										<span className="font-mono text-gray-500">
											Ref #{activeStop?.id ?? "—"}
										</span>
										{activeOrdersList.length > 1 && (
											<Badge
												variant="secondary"
												className="bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300 font-semibold text-[11px]"
											>
												{activeOrdersList.length} {locale === "hi" ? "संयुक्त ऑर्डर्स" : "Combined Orders"}
											</Badge>
										)}
									</>
								) : (
									t("driver.selectStopToStartLiveHandoverBilling")
								)}
							</p>
						</div>
					</div>
					<Badge
						variant="outline"
						className="w-fit border-blue-500 bg-blue-50 px-3 py-1.5 text-blue-700 font-semibold shadow-2xs"
					>
						<Truck className="mr-1.5 h-4 w-4" />{" "}
						{t("driver.activeDriverSession")}
					</Badge>
				</div>

				{/* ══════════════════════════════════════════════════════════════
				    PHASE 1 — STOPS LIST
				    ══════════════════════════════════════════════════════════════ */}
				{handoverStopId === null && (
					<>
						{isLoading && (
							<div className="flex items-center justify-center py-20">
								<RefreshCw className="h-6 w-6 animate-spin text-blue-500" />
								<span className="ml-3 text-gray-500 font-medium">
									{t("common.loading")}
								</span>
							</div>
						)}

						{!isLoading && routeStops.length === 0 && (
							<Card className="border-dashed border-border/80 bg-gradient-to-b from-card via-card to-muted/20 shadow-sm">
								<CardContent className="flex flex-col items-center justify-center py-14 px-6 text-center">
									<div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 ring-6 ring-blue-50/50 dark:bg-blue-950/50 dark:text-blue-400 dark:ring-blue-900/20">
										<Package className="h-8 w-8" />
									</div>
									<h3 className="font-bold text-foreground text-lg sm:text-xl">
										{locale === "hi" ? "कोई सक्रिय डिलीवरी स्टॉप नहीं" : "No Active Delivery Stops"}
									</h3>
									<p className="mt-1.5 max-w-md text-muted-foreground text-xs leading-relaxed sm:text-sm">
										{locale === "hi"
											? "मैनेजर द्वारा आपको अभी कोई सक्रिय रूट असाइन नहीं किया गया है। डिस्पैच होते ही सभी ऑर्डर्स यहाँ दिखेंगे।"
											: "Your delivery manager has not assigned any active customer stops to you yet. Once your route is dispatched, your customer orders and handover verification tools will appear here."}
									</p>
									<div className="mt-6 flex flex-wrap items-center justify-center gap-3">
										<Button
											variant="outline"
											size="sm"
											onClick={refetch}
											className="gap-2 text-xs"
										>
											<RefreshCw className="h-3.5 w-3.5" />{" "}
											{locale === "hi" ? "रूट चेक करें" : "Check for New Route"}
										</Button>
										<Button size="sm" asChild className="gap-2 text-xs">
											<Link href="/driver/route">
												<MapPin className="h-3.5 w-3.5" />{" "}
												{locale === "hi" ? "रूट डैशबोर्ड देखें" : "View Route Dashboard"}
											</Link>
										</Button>
									</div>
								</CardContent>
							</Card>
						)}

						{!isLoading && routeStops.length > 0 && (
							<div className="space-y-6">
								{/* Top Bar: Quick Search & Date Filter Pills */}
								<div className="flex flex-col gap-3 rounded-2xl border border-border/80 bg-card p-3.5 shadow-2xs">
									<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
										{/* Search Bar Input */}
										<div className="relative flex-1">
											<Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
											<Input
												type="text"
												value={stopSearchQuery}
												onChange={(e) => setStopSearchQuery(e.target.value)}
												placeholder={
													locale === "hi"
														? "ग्राहक के नाम या ऑर्डर नंबर (ORD-...) से खोजें..."
														: "Search by Customer Name or Order # (ORD-595)..."
												}
												className="pl-9 pr-8 h-9 text-xs bg-background border-border/80 rounded-xl shadow-2xs focus-visible:ring-1 focus-visible:ring-blue-500"
											/>
											{stopSearchQuery && (
												<button
													type="button"
													onClick={() => setStopSearchQuery("")}
													className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground cursor-pointer"
												>
													<X className="h-4 w-4" />
												</button>
											)}
										</div>

										<div className="flex flex-wrap items-center gap-2 shrink-0">
											<Badge
												variant="outline"
												className="gap-1.5 px-3 py-1 text-xs font-semibold bg-background"
											>
												<Package className="h-3.5 w-3.5 text-blue-600" />
												{routeStops.length} {t("driver.totalStops")}
											</Badge>
											<Badge
												variant="outline"
												className="gap-1.5 border-amber-400 bg-amber-50 px-3 py-1 text-amber-700 text-xs font-semibold dark:bg-amber-950/40 dark:text-amber-300"
											>
												{
													routeStops.filter(
														(s) =>
															s.status !== "delivered" &&
															s.status !== "completed" &&
															s.status !== "failed",
													).length
												}{" "}
												{t("status.pending")}
											</Badge>
											<Badge
												variant="outline"
												className="gap-1.5 border-emerald-400 bg-emerald-50 px-3 py-1 text-emerald-700 text-xs font-semibold dark:bg-emerald-950/40 dark:text-emerald-300"
											>
												<CheckCircle className="h-3.5 w-3.5 text-emerald-600" />
												{
													routeStops.filter(
														(s) =>
															s.status === "delivered" || s.status === "completed",
													).length
												}{" "}
												{t("status.delivered")}
											</Badge>
										</div>
									</div>

									{/* Status Filter Tab Bar (Pending vs Handover Completed) */}
									<div className="flex flex-wrap items-center justify-between gap-2.5 pb-2 border-b border-border/60">
										<div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-border/60">
											<Button
												type="button"
												variant={deliveryFilterTab === "pending" ? "default" : "ghost"}
												size="sm"
												className={`h-8 px-3 text-xs font-bold rounded-lg transition-all ${
													deliveryFilterTab === "pending"
														? "bg-blue-600 text-white shadow-xs"
														: "text-slate-600 hover:text-slate-900 dark:text-slate-300"
												}`}
												onClick={() => setDeliveryFilterTab("pending")}
											>
												<Package className="mr-1.5 h-3.5 w-3.5" />
												<span>
													{locale === "hi" ? "बाकी डिलीवरी (Live Pending)" : "Live Pending Stops"}
												</span>
												{totalPendingStops > 0 && (
													<Badge className="ml-1.5 bg-blue-100 text-blue-900 dark:bg-blue-900 dark:text-blue-100 text-[10px] px-1.5 py-0 font-mono font-bold">
														{totalPendingStops}
													</Badge>
												)}
											</Button>
											<Button
												type="button"
												variant={deliveryFilterTab === "delivered" ? "default" : "ghost"}
												size="sm"
												className={`h-8 px-3 text-xs font-bold rounded-lg transition-all ${
													deliveryFilterTab === "delivered"
														? "bg-emerald-600 text-white shadow-xs"
														: "text-slate-600 hover:text-slate-900 dark:text-slate-300"
												}`}
												onClick={() => setDeliveryFilterTab("delivered")}
											>
												<CheckCircle className="mr-1.5 h-3.5 w-3.5 text-emerald-500" />
												<span>
													{locale === "hi" ? "पूरे हुए हैंडओवर (Handover Done)" : "Handover Done"}
												</span>
												{totalDeliveredStops > 0 && (
													<Badge className="ml-1.5 bg-emerald-100 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100 text-[10px] px-1.5 py-0 font-mono font-bold">
														{totalDeliveredStops}
													</Badge>
												)}
											</Button>
											<Button
												type="button"
												variant={deliveryFilterTab === "all" ? "default" : "ghost"}
												size="sm"
												className={`h-8 px-3 text-xs font-bold rounded-lg transition-all ${
													deliveryFilterTab === "all"
														? "bg-slate-700 text-white shadow-xs"
														: "text-slate-600 hover:text-slate-900 dark:text-slate-300"
												}`}
												onClick={() => setDeliveryFilterTab("all")}
											>
												<span>{locale === "hi" ? "सभी (All Stops)" : "All Stops"}</span>
												<span className="ml-1 font-mono text-[10px] opacity-70">
													({routeStops.length})
												</span>
											</Button>
										</div>

										<Button
											asChild
											variant="outline"
											size="sm"
											className="h-8 gap-1.5 text-xs font-semibold border-indigo-200 bg-indigo-50/60 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-300"
										>
											<Link href="/driver/history">
												<History className="h-3.5 w-3.5 text-indigo-600" />
												<span>
													{locale === "hi"
														? "डिलीवरी हिस्ट्री (View & Edit Past Bills)"
														: "Delivery History"}
												</span>
											</Link>
										</Button>
									</div>

									{/* Quick Date Filter Tabs */}
									<div className="flex flex-wrap items-center justify-between border-t border-border/50 pt-2.5 gap-2">
										<span className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1.5">
											<CalendarDays className="h-3.5 w-3.5 text-blue-600" />
											<span>{locale === "hi" ? "तारीख अनुसार देखें:" : "Filter Date:"}</span>
										</span>

										<div className="flex flex-wrap items-center gap-1.5 bg-muted/40 p-1 rounded-xl border border-border/60">
											<Button
												type="button"
												variant={stopDateFilter === "all" ? "default" : "ghost"}
												size="sm"
												className={`h-7 px-2.5 text-xs font-semibold rounded-lg ${
													stopDateFilter === "all" ? "bg-blue-600 text-white shadow-xs" : "text-muted-foreground"
												}`}
												onClick={() => setStopDateFilter("all")}
											>
												{locale === "hi" ? "सभी तारीखें" : "All Dates"}
											</Button>
											<Button
												type="button"
												variant={stopDateFilter === "today" ? "default" : "ghost"}
												size="sm"
												className={`h-7 px-2.5 text-xs font-semibold rounded-lg ${
													stopDateFilter === "today" ? "bg-blue-600 text-white shadow-xs" : "text-muted-foreground"
												}`}
												onClick={() => setStopDateFilter("today")}
											>
												{locale === "hi" ? "आज (Today)" : "Today"}
											</Button>
											<Button
												type="button"
												variant={stopDateFilter === "yesterday" ? "default" : "ghost"}
												size="sm"
												className={`h-7 px-2.5 text-xs font-semibold rounded-lg ${
													stopDateFilter === "yesterday" ? "bg-blue-600 text-white shadow-xs" : "text-muted-foreground"
												}`}
												onClick={() => setStopDateFilter("yesterday")}
											>
												{locale === "hi" ? "कल (Yesterday)" : "Yesterday"}
											</Button>
											<Button
												type="button"
												variant={stopDateFilter === "earlier" ? "default" : "ghost"}
												size="sm"
												className={`h-7 px-2.5 text-xs font-semibold rounded-lg ${
													stopDateFilter === "earlier" ? "bg-blue-600 text-white shadow-xs" : "text-muted-foreground"
												}`}
												onClick={() => setStopDateFilter("earlier")}
											>
												{locale === "hi" ? "पिछली तारीखें" : "Earlier Dates"}
											</Button>
										</div>
									</div>
								</div>

								{/* Date-wise Section Banners & Stop Cards */}
								{groupedStopsByDate.length === 0 ? (
									<div className="rounded-2xl border-2 border-dashed border-emerald-300 bg-emerald-50/70 p-8 text-center text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-100 shadow-xs">
										<CheckCircle className="mx-auto h-12 w-12 text-emerald-600 mb-3" />
										<h3 className="font-bold text-lg">
											{deliveryFilterTab === "pending"
												? locale === "hi"
													? "सभी ऑर्डर्स सफलतापूर्वक हैंडओवर हो चुके हैं! 🎉"
													: "All Orders Successfully Handed Over! 🎉"
												: locale === "hi"
													? "कोई डिलीवरी स्टॉप नहीं मिला"
													: "No delivery stops found"}
										</h3>
										<p className="text-xs text-emerald-800 dark:text-emerald-300 max-w-md mx-auto mt-1 mb-5">
											{deliveryFilterTab === "pending"
												? locale === "hi"
													? "इस समय कोई लंबित डिलीवरी बाकी नहीं है। हैंडओवर किए गए बिल देखने, रसीद प्रिंट करने या एडिट करने के लिए डिलीवरी हिस्ट्री पर जाएं।"
													: "All active orders have been delivered and settled. To view settled receipts or edit completed handovers, visit Delivery History."
												: locale === "hi"
													? "कृपया सर्च या तारीख फिल्टर बदलकर पुनः देखें।"
													: "Please adjust your search or date filter."}
										</p>
										<div className="flex flex-wrap items-center justify-center gap-3">
											<Button
												asChild
												className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs gap-1.5 shadow-sm"
											>
												<Link href="/driver/history">
													<History className="h-4 w-4" />
													<span>
														{locale === "hi"
															? "डिलीवरी हिस्ट्री देखें (Delivery History)"
															: "View Delivery History"}
													</span>
												</Link>
											</Button>
											{totalDeliveredStops > 0 && deliveryFilterTab === "pending" && (
												<Button
													type="button"
													variant="outline"
													size="sm"
													onClick={() => setDeliveryFilterTab("delivered")}
													className="border-emerald-400 text-emerald-800 hover:bg-emerald-100 text-xs gap-1 font-semibold dark:border-emerald-700 dark:text-emerald-300"
												>
													<CheckCircle className="h-3.5 w-3.5 text-emerald-600" />
													<span>
														{locale === "hi"
															? `पूरे हो चुके ${totalDeliveredStops} बिल देखें`
															: `Show Completed Bills (${totalDeliveredStops})`}
													</span>
												</Button>
											)}
										</div>
									</div>
								) : (
									groupedStopsByDate.map((dateGroup) => (
									<div key={dateGroup.dateKey} className="space-y-3.5 pt-1">
										{/* Date Section Header Card */}
										<div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-blue-200/90 bg-gradient-to-r from-blue-50/90 via-blue-50/40 to-card p-3.5 shadow-2xs dark:border-blue-900/50 dark:from-blue-950/40 dark:to-slate-900/40">
											<div className="flex items-center gap-2.5">
												<div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white shadow-xs shrink-0">
													<CalendarDays className="h-5 w-5" />
												</div>
												<div>
													<h3 className="font-bold text-slate-900 text-sm sm:text-base dark:text-slate-100 flex items-center gap-2">
														<span>{dateGroup.title}</span>
														<Badge
															variant="secondary"
															className={`font-mono font-bold text-xs ${
																dateGroup.isToday
																	? "bg-blue-600 text-white"
																	: dateGroup.isYesterday
																		? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300"
																		: "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200"
															}`}
														>
															{formatDateDisplay(dateGroup.dateKey)}
														</Badge>
													</h3>
													<p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
														{dateGroup.stops.length} {locale === "hi" ? "कुल स्टॉप्स" : "Total Stops"} • {dateGroup.pendingCount} {locale === "hi" ? "लंबित" : "Pending"} • {dateGroup.deliveredCount} {locale === "hi" ? "पूरे हुए" : "Delivered"}
													</p>
												</div>
											</div>

											<div className="flex items-center gap-2">
												<span className="text-xs text-muted-foreground font-medium hidden sm:inline">
													{locale === "hi" ? "तारीख का कुल बिल:" : "Date Bill Total:"}
												</span>
												<Badge variant="outline" className="border-emerald-400 bg-emerald-50 text-emerald-800 font-mono font-bold text-xs sm:text-sm px-3 py-1 dark:bg-emerald-950/50 dark:text-emerald-300 shadow-2xs">
													₹{dateGroup.dateTotalAmount.toLocaleString("en-IN")}
												</Badge>
											</div>
										</div>

										{/* Stop cards inside Date Group */}
										<div className="grid gap-4 sm:grid-cols-2">
											{dateGroup.stops.map((stop, idx) => {
										const isDone =
											stop.status === "delivered" ||
											stop.status === "completed";
										const isFailed = stop.status === "failed";
										return (
											<Card
												key={stop.id}
												className={`shadow-xs transition-all border ${
													isDone
														? "border-emerald-200 bg-emerald-50/30 dark:border-emerald-900 dark:bg-emerald-950/20"
														: isFailed
															? "border-red-200 bg-red-50/30 dark:border-red-900"
															: "hover:border-blue-300 hover:shadow-md bg-card"
												}`}
											>
												<CardHeader className="pb-3">
													<div className="flex items-start justify-between gap-2">
														<div className="flex items-center gap-2">
															<span className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-100 font-bold text-blue-700 text-xs dark:bg-blue-900 dark:text-blue-300">
																{idx + 1}
															</span>
															<div>
																<CardTitle className="text-base leading-tight">
																	{stop.customerName}
																</CardTitle>
															</div>
														</div>
														<Badge
															variant={getStatusVariant(stop.status)}
															className="shrink-0 text-xs"
														>
															{getStatusLabel(stop.status)}
														</Badge>
													</div>
												</CardHeader>

												<CardContent className="space-y-2.5 pb-4 text-sm">
													{/* Address + 1-Tap Google Maps Navigation */}
													{(stop.address || (stop.latitude && stop.longitude)) && (
														<div className="flex items-start justify-between gap-2 text-gray-600 dark:text-gray-400">
															<div className="flex items-start gap-2 min-w-0 flex-1">
																<MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
																<span className="text-xs leading-snug">
																	{stop.address || `${stop.latitude}, ${stop.longitude}`}
																</span>
															</div>
															<a
																href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
																	stop.latitude && stop.longitude
																		? `${stop.latitude},${stop.longitude}`
																		: stop.address,
																)}`}
																target="_blank"
																rel="noopener noreferrer"
																onClick={(e) => e.stopPropagation()}
																className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-blue-300 bg-blue-50 px-2 font-semibold text-[11px] text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300"
																title="Navigate in Google Maps"
															>
																<Navigation className="h-3 w-3" />
																{locale === "hi" ? "रास्ता" : "Navigate"}
															</a>
														</div>
													)}
													{/* Phone + 1-Tap Direct Call */}
													{stop.phone && (
														<div className="flex items-center justify-between gap-2 text-gray-600 dark:text-gray-400">
															<div className="flex items-center gap-2">
																<Phone className="h-4 w-4 shrink-0 text-gray-400" />
																<span className="text-xs font-mono">{stop.phone}</span>
															</div>
															{stop.phone !== "N/A" && (
																<a
																	href={`tel:${stop.phone.replace(/\s+/g, "")}`}
																	onClick={(e) => e.stopPropagation()}
																	className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-emerald-400/60 bg-emerald-50 px-2 font-semibold text-[11px] text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
																	title="Call Customer"
																>
																	<Phone className="h-3 w-3" />
																	{locale === "hi" ? "कॉल" : "Call"}
																</a>
															)}
														</div>
													)}

													{/* Orders tags breakdown */}
													<div className="flex flex-wrap items-center gap-1.5 pt-1">
														{stop.orders && stop.orders.length > 0 ? (
															stop.orders.map((ord: any) => (
																<span
																	key={ord.id}
																	className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50/80 px-2 py-0.5 font-mono text-[11px] font-bold text-blue-700 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300 shadow-2xs"
																>
																	<Package className="h-3 w-3" />
																	ORD-{ord.id}
																	{ord.total_amount > 0 && (
																		<span className="text-blue-950 dark:text-blue-200 font-semibold">
																			(₹{ord.total_amount})
																		</span>
																	)}
																</span>
															))
														) : (
															<span className="font-mono text-gray-500 text-xs">
																{typeof stop.orderId === "string" &&
																stop.orderId.startsWith("ORD-")
																	? stop.orderId
																	: `ORD-${stop.orderId || stop.id}`}
															</span>
														)}
														{stop.ordersCount && stop.ordersCount > 1 && (
															<span className="inline-flex items-center rounded-full bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-purple-800 dark:bg-purple-950 dark:text-purple-300">
																{stop.ordersCount} {locale === "hi" ? "ऑर्डर्स" : "Orders"}
															</span>
														)}
													</div>

													{/* Order Items preview */}
													{stop.orderItems && stop.orderItems.length > 0 && (
														<div className="mt-2 rounded-lg border border-gray-100 bg-gray-50/70 dark:border-gray-800 dark:bg-gray-800/40 overflow-hidden">
															<div className="flex items-center justify-between border-gray-100 border-b px-3 py-1.5 dark:border-gray-700 bg-muted/30">
																<span className="font-semibold text-[11px] text-gray-600 uppercase tracking-wide dark:text-gray-400 flex items-center gap-1.5">
																	<Package className="h-3.5 w-3.5 text-blue-500" />
																	{locale === "hi" ? "सामान सूची" : "Items Preview"} (
																	{stop.orderItems.length})
																</span>
																<span className="font-mono text-xs font-bold text-emerald-600">
																	₹{stop.amountToCollect ?? "—"}
																</span>
															</div>
															<div className="divide-y divide-gray-100 dark:divide-gray-700/60 max-h-36 overflow-y-auto">
																{stop.orderItems.slice(0, 4).map((oi: any, i: number) => (
																	<div
																		key={oi.id ?? i}
																		className="flex items-center justify-between px-3 py-1.5 text-xs"
																	>
																		<div className="flex items-center gap-2 truncate">
																			<span className="flex h-4 min-w-4 px-1 items-center justify-center rounded bg-blue-100 font-bold text-[10px] text-blue-700 dark:bg-blue-900/50 dark:text-blue-300">
																				{oi.qty}x
																			</span>
																			<span className="text-gray-700 dark:text-gray-300 truncate">
																				{oi.name}
																			</span>
																			{oi.order_id && (
																				<span className="text-[10px] font-mono text-muted-foreground">
																					[ORD-{oi.order_id}]
																				</span>
																			)}
																		</div>
																		{oi.price != null && (
																			<span className="ml-2 shrink-0 font-mono font-semibold text-gray-700 text-xs dark:text-gray-300">
																				₹{oi.price * oi.qty}
																			</span>
																		)}
																	</div>
																))}
																{stop.orderItems.length > 4 && (
																	<div className="px-3 py-1 text-[11px] text-center text-blue-600 font-semibold bg-blue-50/40 dark:bg-blue-950/20">
																		+{stop.orderItems.length - 4} {locale === "hi" ? "और सामान..." : "more items..."}
																	</div>
																)}
															</div>
														</div>
													)}

													{/* Amount to collect */}
													<div className="flex items-center justify-between border-t pt-2">
														<span className="text-xs font-medium text-muted-foreground">
															{locale === "hi" ? "कुल देय राशि:" : "Total Payable Amount:"}
														</span>
														<span className="flex items-center gap-0.5 font-bold font-mono text-base text-blue-600 dark:text-blue-400">
															<IndianRupee className="h-4 w-4" />
															{stop.amountToCollect ?? "—"}
														</span>
													</div>
												</CardContent>

												<CardFooter className="pt-0">
													{isDone ? (
														<div className="flex w-full gap-2">
															<div className="flex flex-1 items-center justify-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 py-2 font-semibold text-emerald-700 text-xs dark:bg-emerald-950/40 dark:text-emerald-300">
																<CheckCircle className="h-4 w-4" />{" "}
																{t("driver.handoverCompleted")}
															</div>
															{stop.phone && stop.phone !== "N/A" && (
																<Button
																	type="button"
																	variant="outline"
																	size="sm"
																	className="border-green-500/40 bg-green-50/70 text-green-700 text-xs hover:bg-green-100 dark:bg-green-950/40 dark:text-green-300"
																	title="Send Receipt on WhatsApp"
																	onClick={() => {
																		const orderLabel =
																			stop.orders && stop.orders.length > 0
																				? stop.orders.map((o: any) => `ORD-${o.id}`).join(", ")
																				: typeof stop.orderId === "string" && stop.orderId.startsWith("ORD-")
																					? stop.orderId
																					: `ORD-${stop.orderId || stop.id}`;
																		const url = generateDeliveryReceiptWhatsAppLink({
																			customerName: stop.customerName || "Customer",
																			customerPhone: stop.phone,
																			orderLabel,
																			totalAmount: Number(stop.amountToCollect || 0),
																		});
																		window.open(url, "_blank", "noopener,noreferrer");
																	}}
																>
																	<MessageCircle className="h-3.5 w-3.5 mr-1" />
																	WA
																</Button>
															)}
															<Button
																variant="outline"
																size="sm"
																className="border-emerald-300 text-emerald-700 text-xs hover:bg-emerald-100 dark:hover:bg-emerald-900/40"
																onClick={() => handleOpenHandover(stop.id)}
															>
																{t("common.edit")} / {t("common.view")}
															</Button>
														</div>
													) : isFailed ? (
														<div className="flex w-full items-center justify-center gap-1.5 rounded-md border border-red-300 bg-red-50 py-2 font-semibold text-red-700 text-xs dark:bg-red-950/40 dark:text-red-300">
															{t("status.failed")}
														</div>
													) : (
														<Button
															className="w-full gap-2 bg-blue-600 text-white hover:bg-blue-700 font-semibold shadow-xs"
															onClick={() => handleOpenHandover(stop.id)}
														>
															<FileText className="h-4 w-4" />
															{locale === "hi" ? "सामान जाँचें एवं बिल बनाएं" : "Handover & Live Billing"}
														</Button>
													)}
												</CardFooter>
											</Card>
										);
									})}
								</div>
							</div>
						))
					)}
					</div>
				)}
					</>
				)}

				{/* ══════════════════════════════════════════════════════════════
				    PHASE 2 — HANDOVER & BILL PANEL (WITH ORDER SEPARATION & FILTERING)
				    ══════════════════════════════════════════════════════════════ */}
				{handoverStopId !== null && (
					<div className="grid gap-6 md:grid-cols-12 items-start">
						{/* Left Column: Item Inspection & Return/Damage Entry */}
						<div className="space-y-4 md:col-span-7">
							<Card className="shadow-sm border">
								<CardHeader className="border-b bg-gradient-to-r from-blue-50/50 via-gray-50/50 to-muted/20 pb-3 dark:from-blue-950/20 dark:via-gray-800/50 dark:to-gray-800/30">
									<div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
										<div>
											<CardTitle className="flex items-center gap-2 text-base font-bold">
												<Package className="h-4 w-4 text-blue-600" />
												{locale === "hi"
													? "सामान वितरण सत्यापन (Itemized Verification)"
													: "Itemized Delivery Verification"}
											</CardTitle>
											<CardDescription className="text-xs">
												{locale === "hi"
													? "ग्राहकों को सौंपे गए या लौटाए गए सामान की मात्रा समायोजित करें।"
													: "Adjust quantities for items kept vs returned/damaged."}
											</CardDescription>
										</div>

										<div className="flex flex-wrap items-center gap-2">
											<Button
												type="button"
												variant="outline"
												size="sm"
												className={`h-8 gap-1 text-xs font-semibold transition-colors shadow-2xs ${
													filteredItems.length > 0 &&
													filteredItems.every((i) => i.checked)
														? "border-emerald-500 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300"
														: "border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300"
												}`}
												onClick={handleToggleAllChecks}
											>
												<CheckSquare className="h-3.5 w-3.5 text-emerald-600" />
												{filteredItems.length > 0 &&
												filteredItems.every((i) => i.checked)
													? locale === "hi" ? "सभी अनचेक करें" : "Uncheck All"
													: locale === "hi" ? "सभी सामान टिक करें" : "Tick All Items"}
											</Button>
											<Button
												type="button"
												variant="outline"
												size="sm"
												className="h-8 gap-1 border-blue-300 bg-blue-50 text-blue-700 text-xs font-semibold hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300 shadow-2xs"
												onClick={() => setExtraModalOpen(true)}
											>
												<Plus className="h-3.5 w-3.5" />{" "}
												{locale === "hi" ? "+ वैन स्टॉक जोड़ें" : "+ Add Van Stock"}
											</Button>
										</div>
									</div>

									{/* ── Order Filter & Pills Bar (The core user request) ── */}
									<div className="mt-3 space-y-2 border-t pt-3">
										<div className="flex items-center justify-between text-xs">
											<span className="font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-1.5">
												<Layers className="h-3.5 w-3.5 text-blue-600" />
												{locale === "hi"
													? "ऑर्डर अनुसार अलग-अलग देखें (Filter by Order Number):"
													: "Filter by Order Number:"}
											</span>
											{selectedOrderFilter !== "all" && (
												<button
													type="button"
													onClick={() => setSelectedOrderFilter("all")}
													className="text-[11px] font-bold text-blue-600 hover:underline cursor-pointer flex items-center gap-1"
												>
													<X className="h-3 w-3" />{" "}
													{locale === "hi" ? "सभी ऑर्डर्स देखें" : "Show All Orders"}
												</button>
											)}
										</div>

										<div className="flex flex-wrap gap-1.5">
											{/* All Orders Button */}
											<button
												type="button"
												onClick={() => setSelectedOrderFilter("all")}
												className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all cursor-pointer border ${
													selectedOrderFilter === "all"
														? "bg-blue-600 text-white border-blue-600 shadow-sm ring-2 ring-blue-500/20"
														: "bg-white text-gray-700 border-gray-200 hover:bg-gray-100 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-700"
												}`}
											>
												<Package className="h-3.5 w-3.5" />
												<span>{locale === "hi" ? "सभी ऑर्डर्स (All)" : "All Orders"}</span>
												<span
													className={`rounded-full px-1.5 py-0.2 text-[10px] ${
														selectedOrderFilter === "all"
															? "bg-blue-700 text-white"
															: "bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300"
													}`}
												>
													{items.length} {locale === "hi" ? "सामान" : "items"}
												</span>
											</button>

											{/* Individual Order Buttons */}
											{activeOrdersList.map((ord) => {
												const isSelected = selectedOrderFilter === ord.id;
												const isSelectedForDelivery = ord.isDeliverySelected !== false;
												return (
													<button
														key={ord.id}
														type="button"
														onClick={() => setSelectedOrderFilter(ord.id)}
														className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-all cursor-pointer border ${
															isSelected
																? "bg-indigo-600 text-white border-indigo-600 shadow-sm ring-2 ring-indigo-500/20"
																: !isSelectedForDelivery
																	? "bg-amber-50/80 text-amber-900 border-amber-300 dark:bg-amber-950/30 dark:text-amber-300"
																	: "bg-white text-gray-700 border-gray-200 hover:border-indigo-300 hover:bg-indigo-50/50 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-700 dark:hover:bg-gray-700"
														}`}
													>
														<span className="font-mono font-bold">
															{ord.orderIdStr}
														</span>
														<span
															className={`rounded px-1.5 py-0.2 font-mono text-[10px] inline-flex items-center gap-1 ${
																isSelected
																	? "bg-indigo-700 text-white"
																	: !isSelectedForDelivery
																		? "bg-amber-200/80 text-amber-900 dark:bg-amber-900 dark:text-amber-200"
																		: "bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"
															}`}
														>
															{isSelectedForDelivery ? (
																`₹${ord.deliveredTotal}`
															) : (
																<>
																	<Clock className="h-2.5 w-2.5 shrink-0" />
																	<span>Pending</span>
																</>
															)}
														</span>
														<span
															className={`text-[10px] font-normal ${
																isSelected ? "text-indigo-100" : "text-gray-500"
															}`}
														>
															({ord.checkedCount}/{ord.itemsCount} ✓)
														</span>
													</button>
												);
											})}

											{/* Van Stock items button if added */}
											{vanStockItemsCount > 0 && (
												<button
													type="button"
													onClick={() => setSelectedOrderFilter("van_stock")}
													className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-all cursor-pointer border ${
														selectedOrderFilter === "van_stock"
															? "bg-emerald-600 text-white border-emerald-600 shadow-sm ring-2 ring-emerald-500/20"
															: "bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
													}`}
												>
													<Plus className="h-3.5 w-3.5" />
													<span>Van Stock</span>
													<span className="rounded bg-emerald-200/80 dark:bg-emerald-900 px-1 py-0.2 font-mono text-[10px]">
														+₹{vanStockDeliveredTotal}
													</span>
												</button>
											)}
										</div>

										{/* Search box for quick filtering within or across orders */}
										<div className="relative pt-1">
											<Search className="absolute left-2.5 top-3.5 h-3.5 w-3.5 text-gray-400" />
											<Input
												type="text"
												placeholder={
													locale === "hi"
														? "सामान का नाम या कोड खोजें (Search item in order)..."
														: "Search item name, order # or return reason..."
												}
												value={searchQuery}
												onChange={(e) => setSearchQuery(e.target.value)}
												className="h-8 pl-8 pr-8 text-xs bg-white dark:bg-gray-900"
											/>
											{searchQuery && (
												<button
													type="button"
													onClick={() => setSearchQuery("")}
													className="absolute right-2.5 top-3 text-gray-400 hover:text-gray-600"
												>
													<X className="h-3.5 w-3.5" />
												</button>
											)}
										</div>
									</div>
								</CardHeader>

								<CardContent className="p-3 space-y-4">
									{filteredItems.length === 0 ? (
										<div className="py-12 text-center text-muted-foreground text-xs space-y-2">
											<Package className="mx-auto mb-2 h-8 w-8 opacity-40 text-blue-500" />
											<p className="font-semibold text-sm text-foreground">
												{items.length === 0
													? locale === "hi"
														? "इस ग्राहक स्टॉप के लिए कोई पूर्व-आबंटित सामान नहीं है"
														: "No pre-allocated items assigned to this customer stop"
													: locale === "hi"
														? "कोई सामान नहीं मिला"
														: "No items match current order filter or search query"}
											</p>
											<p className="text-gray-500 text-xs max-w-sm mx-auto">
												{items.length === 0
													? locale === "hi"
														? "यदि ग्राहक सामान लेना चाहता है, तो वैन में रखे अतिरिक्त बफ़र या पिछले स्टॉप से लौटाए गए सामान को जोड़ने के लिए नीचे दिए गए बटन पर क्लिक करें।"
														: "If this customer wishes to purchase goods on-the-spot, click below to add items from extra van buffer stock or customer returns."
													: locale === "hi"
														? "कृपया फ़िल्टर रीसेट करें या दूसरा खोज शब्द दर्ज करें।"
														: "Please reset order filter or search for a different item."}
											</p>
											{items.length === 0 ? (
												<Button
													type="button"
													variant="outline"
													size="sm"
													onClick={() => setExtraModalOpen(true)}
													className="mt-3 gap-1.5 border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300"
												>
													<Plus className="h-3.5 w-3.5" />
													{locale === "hi" ? "+ वैन स्टॉक से सामान जोड़ें" : "+ Add from Van Stock"}
												</Button>
											) : (
												<Button
													variant="link"
													size="sm"
													onClick={() => {
														setSelectedOrderFilter("all");
														setSearchQuery("");
													}}
													className="mt-2 text-xs"
												>
													{locale === "hi" ? "फ़िल्टर रीसेट करें" : "Reset Filters"}
												</Button>
											)}
										</div>
									) : (
										groupedItemsByOrder.map((group) => {
											const isCollapsed = collapsedOrders[group.orderIdKey];
											return (
												<div
													key={group.orderIdKey}
													className="rounded-xl border bg-card shadow-2xs overflow-hidden transition-all"
												>
													{/* Group Section Header */}
													<div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-gradient-to-r from-muted/60 via-muted/40 to-muted/20 border-b">
														<div className="flex items-center gap-2 flex-wrap">
															<button
																type="button"
																onClick={() => toggleCollapseOrder(group.orderIdKey)}
																className="p-1 text-muted-foreground hover:text-foreground cursor-pointer rounded hover:bg-muted"
																title={isCollapsed ? "Expand" : "Collapse"}
															>
																{isCollapsed ? (
																	<ChevronDown className="h-4 w-4" />
																) : (
																	<ChevronUp className="h-4 w-4" />
																)}
															</button>
															<span className="font-bold text-xs sm:text-sm text-foreground flex items-center gap-2">
																<Package className="h-4 w-4 text-blue-600" />
																{group.orderTitle}
															</span>
															<Badge
																variant="secondary"
																className="font-mono text-[10px] font-bold bg-blue-100/70 text-blue-800 dark:bg-blue-950 dark:text-blue-300"
															>
																{group.items.length} {locale === "hi" ? "सामान" : "Items"}
															</Badge>
															{group.orderIdNumeric !== undefined && (
																<Badge
																	variant={group.isOrderDeliverySelected ? "default" : "outline"}
																	className={`text-[10px] font-bold py-0.5 ${
																		group.isOrderDeliverySelected
																			? "bg-emerald-600 text-white hover:bg-emerald-700"
																			: "border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
																	}`}
																>
																	{group.isOrderDeliverySelected ? (
																		<span className="inline-flex items-center gap-1">
																			<Check className="h-3 w-3" />
																			<span>{locale === "hi" ? "इस बिल में शामिल" : "In Current Bill"}</span>
																		</span>
																	) : (
																		<span className="inline-flex items-center gap-1">
																			<Clock className="h-3 w-3" />
																			<span>{locale === "hi" ? "बाद में डिलीवर होगा (लंबित)" : "Deliver Later (Pending)"}</span>
																		</span>
																	)}
																</Badge>
															)}
														</div>

														<div className="flex items-center gap-2">
															<span className="font-mono font-bold text-xs text-foreground">
																{group.isOrderDeliverySelected ? (
																	`₹${group.orderTotal}`
																) : (
																	<span className="text-muted-foreground line-through text-[11px]" title="Excluded from this bill">
																		₹{group.expectedTotal || group.orderTotal}
																	</span>
																)}
															</span>
															{group.orderIdNumeric !== undefined && (
																<Button
																	type="button"
																	variant="outline"
																	size="sm"
																	onClick={() => handleToggleOrderDelivery(group.orderIdNumeric!)}
																	className={`h-6 px-2 text-[11px] font-semibold transition-all ${
																		group.isOrderDeliverySelected
																			? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
																			: "border-emerald-500 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300"
																	}`}
																	title={group.isOrderDeliverySelected ? "Exclude this order and keep it pending for later" : "Include this order in current handover bill"}
																>
																	{group.isOrderDeliverySelected ? (
																		<span className="inline-flex items-center gap-1">
																			<Clock className="h-3 w-3" />
																			<span>{locale === "hi" ? "बाद में करें" : "Deliver Later"}</span>
																		</span>
																	) : (
																		<span className="inline-flex items-center gap-1">
																			<Plus className="h-3 w-3" />
																			<span>{locale === "hi" ? "अभी डिलीवर करें" : "Deliver Now"}</span>
																		</span>
																	)}
																</Button>
															)}
															{group.isOrderDeliverySelected && (
																<Button
																	type="button"
																	variant="ghost"
																	size="sm"
																	onClick={() => handleToggleGroupChecks(group.orderIdKey)}
																	className="h-6 px-2 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950"
																>
																	<CheckSquare className="mr-1 h-3 w-3 text-emerald-600" />
																	{group.allChecked
																		? locale === "hi" ? "अनचेक" : "Uncheck"
																		: locale === "hi" ? "पूरा टिक करें" : "Tick Order"}
																</Button>
															)}
														</div>
													</div>

													{/* Excluded order banner */}
													{!group.isOrderDeliverySelected && !isCollapsed && (
														<div className="p-2.5 bg-amber-50/80 border-b border-amber-200 text-amber-900 dark:bg-amber-950/30 dark:border-amber-900/50 dark:text-amber-300 text-xs flex items-center justify-between gap-2">
															<span className="flex items-center gap-1.5 font-medium">
																<Clock className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
																<span>
																	{locale === "hi"
																		? "यह ऑर्डर इस डिलीवरी बिल में शामिल नहीं है। यह ड्राइवर के पास लंबित (Pending) रहेगा ताकि आप इसे बाद में डिलीवर कर सकें।"
																		: "This order is excluded from current bill and will remain pending in your dashboard for later delivery."}
																</span>
															</span>
															{group.orderIdNumeric !== undefined && (
																<Button
																	type="button"
																	size="sm"
																	onClick={() => handleToggleOrderDelivery(group.orderIdNumeric!)}
																	className="h-5 px-2 text-[10px] bg-emerald-600 text-white hover:bg-emerald-700 shrink-0"
																>
																	{locale === "hi" ? "शामिल करें" : "Include"}
																</Button>
															)}
														</div>
													)}

													{/* Group Items */}
													{!isCollapsed && (
														<div className="divide-y divide-border/60">
															{group.items.map((item) => (
																<div
																	key={item.id}
																	className={`space-y-2.5 p-3.5 transition-colors ${
																		item.checked
																			? "bg-emerald-50/50 dark:bg-emerald-950/20"
																			: ""
																	}`}
																>
																	<div className="flex items-start justify-between gap-3">
																		<div className="flex items-start gap-3">
																			<button
																				type="button"
																				onClick={() => handleToggleCheck(item.id)}
																				className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition-all cursor-pointer ${
																					item.checked
																						? "border-emerald-600 bg-emerald-600 text-white shadow-xs ring-2 ring-emerald-600/20"
																						: "border-gray-300 bg-white hover:border-emerald-500 dark:border-gray-600 dark:bg-gray-800"
																				}`}
																				title={
																					item.checked
																						? "Handed Over (वितरित)"
																						: "Click to mark as handed over (वितरित चिह्नित करें)"
																				}
																			>
																				<Check
																					className={`h-4 w-4 ${
																						item.checked
																							? "opacity-100 stroke-[3]"
																							: "opacity-0"
																					}`}
																				/>
																			</button>

																			<div>
																				<div className="flex flex-wrap items-center gap-1.5">
																					<h4
																						onClick={() => handleToggleCheck(item.id)}
																						className={`cursor-pointer text-xs sm:text-sm transition-colors ${
																							item.checked
																								? "text-foreground font-semibold"
																								: "text-muted-foreground line-through decoration-muted-foreground/60"
																						}`}
																					>
																						{item.name}
																					</h4>
																					{item.order_id && (
																						<Badge
																							variant="outline"
																							className="font-mono text-[10px] font-bold border-indigo-200 bg-indigo-50/70 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300 py-0"
																						>
																							ORD-{item.order_id}
																						</Badge>
																					)}
																					{item.isVanStock && (
																						<Badge
																							variant="outline"
																							className="font-mono text-[10px] font-bold border-emerald-300 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 py-0"
																						>
																							Van Stock
																						</Badge>
																					)}
																					{item.checked ? (
																						<Badge
																							variant="outline"
																							className="border-emerald-300 bg-emerald-100/80 text-[10px] font-bold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200 py-0"
																						>
																							✓ {locale === "hi" ? "स्वीकृत (बिल में)" : "Billed"}
																						</Badge>
																					) : (
																						<Badge
																							variant="outline"
																							className="border-amber-300 bg-amber-50 text-[10px] font-bold text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300 py-0"
																						>
																							↩ {locale === "hi" ? "वैन स्टॉक (बिल से बाहर)" : "Van Stock Return"}
																						</Badge>
																					)}
																				</div>
																				<p className="text-muted-foreground text-[11px] mt-0.5">
																					{locale === "hi" ? "मूल्य" : "Price"}: ₹{item.price} / unit |{" "}
																					{locale === "hi" ? "अपेक्षित मात्रा" : "Total Expected"}:{" "}
																					<span className="font-semibold text-foreground">{item.originalQty}</span>
																				</p>
																			</div>
																		</div>

																		<span className="font-bold font-mono text-xs sm:text-sm shrink-0">
																			{item.checked ? (
																				<span className="text-foreground">
																					₹{((Number(item.deliveredQty) || 0) * Number(item.price || 0)).toFixed(2).replace(/\.00$/, "")}
																				</span>
																			) : (
																				<span className="text-muted-foreground line-through text-xs font-normal">
																					₹{((Number(item.originalQty) || 0) * Number(item.price || 0)).toFixed(2).replace(/\.00$/, "")}
																				</span>
																			)}
																		</span>
																	</div>

																	{/* Quantity Stepper & Return status */}
																	<div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/40 p-2 text-xs">
																		<div className="flex items-center space-x-2 flex-wrap gap-y-1">
																			<span className="font-semibold text-muted-foreground text-[11px]">
																				{locale === "hi" ? "स्वीकृत मात्रा:" : "Accepted Qty:"}
																			</span>
																			<div className="flex items-center space-x-1 bg-background border rounded-md p-0.5">
																				<Button
																					variant="ghost"
																					size="icon"
																					className="h-6 w-6 rounded"
																					onClick={() => handleQtyChange(item.id, -1)}
																					title="Decrease"
																				>
																					<Minus className="h-3 w-3" />
																				</Button>
																				<DecimalQtyInput
																					value={item.deliveredQty}
																					max={item.originalQty}
																					onChange={(val) => handleDirectQtyChange(item.id, val)}
																				/>
																				<Button
																					variant="ghost"
																					size="icon"
																					className="h-6 w-6 rounded"
																					disabled={item.deliveredQty >= item.originalQty}
																					onClick={() => handleQtyChange(item.id, 1)}
																					title="Increase"
																				>
																					<Plus className="h-3 w-3" />
																				</Button>
																			</div>

																			{/* Quick fractional preset for point / half quantity (e.g. 0.5) */}
																			{item.originalQty >= 1 && (
																				<button
																					type="button"
																					onClick={() =>
																						handleDirectQtyChange(
																							item.id,
																							item.deliveredQty === 0.5 ? item.originalQty : 0.5,
																						)
																					}
																					className={`text-[10px] px-2 py-0.5 rounded font-mono font-bold border transition-colors cursor-pointer ${
																						item.deliveredQty === 0.5
																							? "bg-blue-600 border-blue-600 text-white shadow-2xs"
																							: "bg-blue-50 border-blue-200 text-blue-700 hover:bg-blue-100 dark:bg-blue-950/40 dark:border-blue-800 dark:text-blue-300"
																					}`}
																					title={locale === "hi" ? "मात्रा 0.5 (आधा) सेट करें" : "Set quantity to 0.5 (Half)"}
																				>
																					0.5 {locale === "hi" ? "आधा" : "Half"}
																				</button>
																			)}
																		</div>

																		{!item.checked || item.deliveredQty === 0 ? (
																			<Badge variant="outline" className="gap-1 font-semibold text-[11px] border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
																				<Truck className="h-3 w-3 text-amber-600" />
																				{Number(item.originalQty || item.returnedQty).toFixed(2).replace(/\.00$/, "")} {locale === "hi" ? "पीस वैन स्टॉक में जुड़ेंगे" : "pcs staying in Van Stock"}
																			</Badge>
																		) : item.returnedQty > 0 ? (
																			<Badge variant="destructive" className="gap-1 font-semibold text-[11px]">
																				<AlertTriangle className="h-3 w-3" />
																				{Number(item.returnedQty).toFixed(2).replace(/\.00$/, "")} {locale === "hi" ? "वापस / वैन स्टॉक" : "Returned to Van Stock"}
																			</Badge>
																		) : (
																			<span className="text-[11px] text-emerald-600 font-medium">
																				✓ {locale === "hi" ? "पूरी मात्रा स्वीकृत" : "Full quantity accepted"}
																			</span>
																		)}
																	</div>

																	{/* Reason selection for returns */}
																	{(!item.checked || item.returnedQty > 0) && (
																		<div className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50/50 p-2.5 dark:border-amber-900/50 dark:bg-amber-950/20">
																			<Label className="font-bold text-amber-800 text-[11px] dark:text-amber-400 flex items-center justify-between">
																				<span>{locale === "hi" ? "वैन स्टॉक में वापसी / अस्वीकृति का कारण:" : "Reason for Van Stock Return / Refusal:"}</span>
																				<span className="text-[10px] font-normal text-amber-600">Auto-assigned</span>
																			</Label>
																			<div className="grid gap-1.5 sm:grid-cols-2">
																				<select
																					value={
																						RETURN_PRESET_REASONS.includes(item.returnReason || "")
																							? item.returnReason
																							: "Custom / Other Reason"
																					}
																					onChange={(e) => {
																						const val = e.target.value;
																						if (val !== "Custom / Other Reason") {
																							handleReasonChange(item.id, val);
																						}
																					}}
																					className="h-8 rounded-md border border-amber-200 bg-white px-2 text-xs text-foreground dark:border-amber-800 dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-amber-500"
																				>
																					{RETURN_PRESET_REASONS.map((r) => (
																						<option key={r} value={r}>
																							{r}
																						</option>
																					))}
																				</select>
																				<Input
																					placeholder={
																						locale === "hi"
																							? "स्पष्टीकरण लिखें..."
																							: "Type specific reason / note..."
																					}
																					value={item.returnReason || ""}
																					onChange={(e) =>
																						handleReasonChange(item.id, e.target.value)
																					}
																					className="h-8 border-amber-200 bg-white text-xs text-foreground dark:border-amber-800 dark:bg-gray-900 focus:border-amber-500"
																				/>
																			</div>
																		</div>
																	)}
																</div>
															))}
														</div>
													)}
												</div>
											);
										})
									)}
								</CardContent>
							</Card>

							{/* Delivery Notes */}
							<Card className="shadow-xs border">
								<CardHeader className="pb-2 pt-3">
									<CardTitle className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
										{locale === "hi" ? "ड्राइवर डिलीवरी टिप्पणी / रिमार्क्स" : "Driver Stop Observations / Remarks"}
									</CardTitle>
								</CardHeader>
								<CardContent className="pb-3">
									<Textarea
										placeholder={
											locale === "hi"
												? "कोई विशेष टिप्पणी लिखें (जैसे: सुरक्षा गार्ड को सामान सौंपा, ग्राहक द्वारा नकद चेक कराया गया...)"
												: "Add any specific delivery remarks (e.g. Handed to security guard, cash verified with customer...)"
										}
										value={notes}
										onChange={(e) => setNotes(e.target.value)}
										rows={2}
										className="text-xs resize-none"
									/>
								</CardContent>
							</Card>
						</div>

						{/* Right Column: Live Bill Summary & Payment Collection with Order Breakdown */}
						<div id="live-invoice-summary" className="space-y-4 md:col-span-5 md:sticky md:top-4 md:self-start max-h-[calc(100vh-2rem)] overflow-y-auto pr-0.5">
							<Card className="border-2 border-blue-500 shadow-md">
								<CardHeader className="rounded-t-lg bg-gradient-to-r from-blue-600 to-indigo-700 text-white p-4">
									<CardTitle className="flex items-center justify-between text-base sm:text-lg font-bold">
										<span className="flex items-center gap-1.5">
											<FileText className="h-5 w-5" />
											{locale === "hi" ? "लाइव बिल सारांश" : "Live Invoice Summary"}
										</span>
										<Badge className="bg-white/20 text-white border-none font-mono text-xs">
											Ref #{activeStop?.id || "STOP-01"}
										</Badge>
									</CardTitle>
									<CardDescription className="text-blue-100 text-xs">
										{locale === "hi" ? "ग्राहक" : "Customer"}:{" "}
										<span className="font-bold text-white">
											{activeStop?.customerName || "Customer"}
										</span>
									</CardDescription>
								</CardHeader>

								<CardContent className="space-y-4 p-4">
									{/* Order-wise Breakdown Accordion/Widget */}
									{activeOrdersList.length > 0 && (
										<div className="rounded-xl border bg-muted/30 p-3 space-y-2">
											<div className="flex items-center justify-between text-xs font-bold text-foreground">
												<span className="flex items-center gap-1.5">
													<Layers className="h-3.5 w-3.5 text-blue-600" />
													{locale === "hi" ? "ऑर्डर अनुसार ब्रेकडाउन:" : "Order-Wise Breakdown:"}
												</span>
												<span className="font-mono text-muted-foreground text-[11px]">
													{activeOrdersList.length} {locale === "hi" ? "ऑर्डर्स" : "Orders"}
												</span>
											</div>

											<div className="space-y-1.5 max-h-48 overflow-y-auto">
												{activeOrdersList.map((ord) => {
													const isFiltered = selectedOrderFilter === ord.id;
													const isSelectedForDelivery = ord.isDeliverySelected !== false;
													return (
														<div
															key={ord.id}
															className={`w-full flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-all border text-left ${
																isFiltered
																	? "bg-indigo-50 border-indigo-300 text-indigo-950 font-bold dark:bg-indigo-950/50 dark:text-indigo-200"
																	: !isSelectedForDelivery
																		? "bg-amber-50/70 border-amber-300/80 text-amber-950 dark:bg-amber-950/30 dark:border-amber-900/50 dark:text-amber-200"
																		: "bg-background border-border/60 hover:bg-muted text-foreground"
															}`}
														>
															<div
																onClick={() =>
																	setSelectedOrderFilter((prev) =>
																		prev === ord.id ? "all" : ord.id,
																	)
																}
																className="flex items-center gap-1.5 flex-wrap flex-1 cursor-pointer"
																title="Click to isolate this order's items"
															>
																<span className="font-mono font-bold text-blue-700 dark:text-blue-300">
																	{ord.orderIdStr}
																</span>
																<span className="text-[10px] text-muted-foreground">
																	({ord.itemsCount} {locale === "hi" ? "सामान" : "items"})
																</span>
																{isSelectedForDelivery ? (
																	ord.discountAmount > 0 && (
																		<span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-extrabold border border-emerald-400 bg-emerald-100 text-emerald-950 shadow-2xs dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-200">
																			🏷️ -₹{ord.discountAmount}
																		</span>
																	)
																) : (
																	<span className="inline-flex items-center gap-1 rounded px-1.5 py-0.2 text-[9px] font-bold border border-amber-400 bg-amber-100 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
																		<Clock className="h-2.5 w-2.5 shrink-0" />
																		<span>{locale === "hi" ? "लंबित रहेगा" : "Pending Later"}</span>
																	</span>
																)}
															</div>
															<div className="flex items-center gap-1.5">
																{isSelectedForDelivery ? (
																	<>
																		<span className="font-mono font-semibold">
																			₹{ord.deliveredTotal}
																		</span>
																		<span className="text-[10px] text-emerald-600 font-bold">
																			{ord.checkedCount}/{ord.itemsCount} ✓
																		</span>
																	</>
																) : (
																	<button
																		type="button"
																		onClick={() => handleToggleOrderDelivery(ord.id)}
																		className="text-[10px] font-bold text-emerald-700 hover:text-emerald-800 hover:underline cursor-pointer bg-emerald-100/80 px-1.5 py-0.5 rounded"
																	>
																		+ {locale === "hi" ? "शामिल करें" : "Deliver Now"}
																	</button>
																)}
															</div>
														</div>
													);
												})}
											</div>
										</div>
									)}

									{/* Applied Discount Banner (exact match with Sales Order Invoice) */}
									{billDiscount > 0 && driverDiscount === 0 && (
										<div className="rounded-lg border-2 border-emerald-500/40 bg-emerald-500/15 p-3 text-emerald-950 dark:text-emerald-200 space-y-2 shadow-2xs">
											<div className="flex items-center justify-between font-extrabold text-xs sm:text-sm">
												<span className="flex items-center gap-1.5 font-bold">
													<Tag className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
													{locale === "hi" ? "बिल पर लागू छूट (Applied Discount):" : "Applied Discount:"}
												</span>
												<span className="font-extrabold font-mono text-emerald-800 dark:text-emerald-200 text-base sm:text-lg">
													-₹{billDiscount}
												</span>
											</div>
											{discountReasonText && (
												<div className="rounded border border-emerald-500/30 bg-white/90 p-2 text-xs text-emerald-950 dark:bg-emerald-950/60 dark:text-emerald-200">
													<span className="font-bold text-emerald-900 dark:text-emerald-300">
														{locale === "hi" ? "छूट कारण / विवरण (Reason): " : "Discount Breakdown / Reason: "}
													</span>
													<span className="font-semibold">{discountReasonText}</span>
												</div>
											)}
										</div>
									)}

									{/* Driver Doorstep Adjustments: Discount & Extra Charges */}
									<div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-3 dark:border-slate-800 dark:bg-slate-900/50">
										<div className="flex items-center justify-between font-bold text-xs text-slate-800 dark:text-slate-200">
											<span className="flex items-center gap-1.5">
												<Tag className="h-3.5 w-3.5 text-blue-600" />
												{locale === "hi" ? "छूट एवं अतिरिक्त शुल्क (Doorstep Adjustments)" : "Doorstep Discount & Extra Charges"}
											</span>
										</div>

										{/* Discount Row */}
										<div className="space-y-1.5">
											<div className="grid grid-cols-12 gap-2 items-center">
												<div className="col-span-5">
													<Label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
														{locale === "hi" ? "छूट (₹ Discount)" : "Discount (₹)"}
													</Label>
													<Input
														type="number"
														min="0"
														step="any"
														value={driverDiscount || ""}
														onChange={(e) => setDriverDiscount(Math.max(0, Number(e.target.value)))}
														placeholder="₹ 0"
														className="font-mono text-xs h-8 bg-white dark:bg-slate-950"
													/>
												</div>
												<div className="col-span-7">
													<Label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 flex items-center justify-between">
														<span>{locale === "hi" ? "छूट का कारण (Reason)" : "Discount Reason"}</span>
														{driverDiscount > 0 && (
															<span className="text-[9px] text-rose-600 font-bold">*अनिवार्य (Required)</span>
														)}
													</Label>
													<Input
														type="text"
														value={driverDiscountReason}
														onChange={(e) => setDriverDiscountReason(e.target.value)}
														placeholder={locale === "hi" ? "छूट का कारण दर्ज करें..." : "Enter reason for discount..."}
														className={`text-xs h-8 bg-white dark:bg-slate-950 ${
															driverDiscount > 0 && !driverDiscountReason.trim()
																? "border-rose-500 focus-visible:ring-rose-500 bg-rose-50/30"
																: ""
														}`}
													/>
												</div>
											</div>
											{driverDiscount > 0 && !driverDiscountReason.trim() && (
												<p className="text-[10px] text-rose-600 font-medium">
													⚠️ {locale === "hi" ? "छूट लागू करने के लिए पहले कारण भरना अनिवार्य है!" : "Reason must be filled first to apply discount!"}
												</p>
											)}
										</div>

										{/* Additional Charge Row */}
										<div className="space-y-1.5 pt-1 border-t border-slate-200/80 dark:border-slate-800">
											<div className="grid grid-cols-12 gap-2 items-center">
												<div className="col-span-5">
													<Label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
														{locale === "hi" ? "अतिरिक्त शुल्क (₹ Extra)" : "Extra Charge (₹)"}
													</Label>
													<Input
														type="number"
														min="0"
														step="any"
														value={driverExtraCharges || ""}
														onChange={(e) => setDriverExtraCharges(Math.max(0, Number(e.target.value)))}
														placeholder="₹ 0"
														className="font-mono text-xs h-8 bg-white dark:bg-slate-950"
													/>
												</div>
												<div className="col-span-7">
													<Label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 flex items-center justify-between">
														<span>{locale === "hi" ? "शुल्क का कारण (Reason)" : "Charge Reason"}</span>
														{driverExtraCharges > 0 && (
															<span className="text-[9px] text-rose-600 font-bold">*अनिवार्य (Required)</span>
														)}
													</Label>
													<Input
														type="text"
														value={driverExtraChargesReason}
														onChange={(e) => setDriverExtraChargesReason(e.target.value)}
														placeholder={locale === "hi" ? "अतिरिक्त शुल्क का कारण..." : "Enter reason for extra charge..."}
														className={`text-xs h-8 bg-white dark:bg-slate-950 ${
															driverExtraCharges > 0 && !driverExtraChargesReason.trim()
																? "border-rose-500 focus-visible:ring-rose-500 bg-rose-50/30"
																: ""
														}`}
													/>
												</div>
											</div>
											{driverExtraCharges > 0 && !driverExtraChargesReason.trim() && (
												<p className="text-[10px] text-rose-600 font-medium">
													⚠️ {locale === "hi" ? "अतिरिक्त शुल्क लगाने के लिए पहले कारण भरना अनिवार्य है!" : "Reason must be filled first to apply extra charge!"}
												</p>
											)}
										</div>
									</div>

									{/* Total calculations */}
									<div className="space-y-2 text-xs sm:text-sm">
										<div className="flex justify-between text-muted-foreground">
											<span>{locale === "hi" ? "सामान का कुल मूल्य / सबटोटल (Items Subtotal)" : "Items Subtotal"}</span>
											<span className="font-mono font-semibold text-foreground">₹{originalTotal}</span>
										</div>
										{totalEffectiveDiscount > 0 && (
											<div className="flex justify-between items-center font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 p-2.5 rounded-lg border border-emerald-300 dark:border-emerald-800 shadow-2xs">
												<div className="flex flex-col">
													<span className="flex items-center gap-1.5 font-bold text-xs sm:text-sm">
														<span>🏷️</span>
														<span>{locale === "hi" ? "लागू छूट (Discount)" : "Discount Applied"}</span>
														{driverDiscount > 0 && (
															<Badge variant="outline" className="text-[10px] py-0.5 px-1.5 font-bold border-emerald-500 text-emerald-800 bg-emerald-100 dark:bg-emerald-900 dark:text-emerald-200">
																{locale === "hi" ? "डोरस्टेप छूट" : "Driver Applied"}
															</Badge>
														)}
													</span>
													{effectiveDiscountReason && (
														<span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold max-w-[260px] truncate mt-0.5">
															{effectiveDiscountReason}
														</span>
													)}
												</div>
												<span className="font-mono font-extrabold text-emerald-700 dark:text-emerald-300 text-base sm:text-lg">
													-₹{totalEffectiveDiscount}
												</span>
											</div>
										)}
										{totalEffectiveExtraCharges > 0 && (
											<div className="flex justify-between font-semibold text-blue-600 dark:text-blue-400">
												<div className="flex flex-col">
													<span className="flex items-center gap-1">
														{locale === "hi" ? "अतिरिक्त शुल्क (Extra Charges)" : "Additional Charges"}
														<Badge variant="outline" className="text-[9px] py-0 px-1 border-blue-500 text-blue-700 bg-blue-50">
															{locale === "hi" ? "डोरस्टेप शुल्क" : "Driver Applied"}
														</Badge>
													</span>
													{effectiveExtraChargesReason && (
														<span className="text-[10px] text-blue-700/80 dark:text-blue-400/80 font-normal max-w-[220px] truncate">
															{effectiveExtraChargesReason}
														</span>
													)}
												</div>
												<span className="font-mono">
													+₹{totalEffectiveExtraCharges}
												</span>
											</div>
										)}
										{totalReturnedValue > 0 && (
											<div className="flex justify-between font-semibold text-amber-600 dark:text-amber-400">
												<span>{locale === "hi" ? "वैन स्टॉक में वापसी (कटौती)" : "Van Stock Return (Deduction)"}</span>
												<span className="font-mono">
													-₹{totalReturnedValue}
												</span>
											</div>
										)}
										<div className="flex justify-between border-t pt-2 font-bold text-base text-foreground">
											<span>{locale === "hi" ? "अंतिम देय राशि (Invoice Grand Total)" : "Invoice Grand Total (To Collect)"}</span>
											<span className="font-mono text-emerald-600 dark:text-emerald-400 text-lg">
												₹{finalTotal}
											</span>
										</div>
									</div>

									{/* Payment Collection */}
									<div className="space-y-3 border-t pt-3">
										<Label className="flex items-center justify-between font-bold text-foreground text-xs">
											<span>{locale === "hi" ? "भुगतान संग्रह मोड (Payment Mode)" : "Payment Collection Mode"}</span>
											<span className="font-normal text-[10px] text-muted-foreground">
												Mixed / Split Supported
											</span>
										</Label>

										<div className="flex gap-2">
											<Button
												type="button"
												variant="outline"
												size="sm"
												className="flex-1 text-xs font-semibold h-8"
												onClick={() => handleQuickFillPayment("fullCash")}
											>
												<IndianRupee className="mr-1 h-3.5 w-3.5 text-emerald-600" /> Full Cash
											</Button>
											<Button
												type="button"
												variant="outline"
												size="sm"
												className="flex-1 text-xs font-semibold h-8"
												onClick={() => handleQuickFillPayment("fullOnline")}
											>
												<QrCode className="mr-1 h-3 w-3 text-blue-600" /> Full Online
											</Button>
											<Button
												type="button"
												variant="outline"
												size="sm"
												className="flex-1 text-xs font-semibold h-8"
												onClick={() => handleQuickFillPayment("halfSplit")}
											>
												50/50 Split
											</Button>
											<Button
												type="button"
												variant="outline"
												size="sm"
												className="text-xs font-semibold h-8 border-purple-400/50 bg-purple-50/60 text-purple-800 hover:bg-purple-100 dark:bg-purple-950/40 dark:text-purple-200"
												onClick={() => setUpiQrOpen(true)}
												title="Show optional UPI QR for exact amount"
											>
												<QrCode className="mr-1 h-3.5 w-3.5 text-purple-600" /> QR
											</Button>
										</div>
										<UpiQrDialog
											open={upiQrOpen}
											onOpenChange={setUpiQrOpen}
											amount={onlineAmount > 0 ? onlineAmount : finalTotal}
											orderRef={
												activeStop?.orderId
													? `${activeStop.orderId}`
													: `Stop #${activeStop?.id || ""}`
											}
											customerName={activeStop?.customerName}
										/>
										<CashDenominationsModal
											open={cashCounterOpen}
											onOpenChange={setCashCounterOpen}
											expectedAmount={Math.max(0, finalTotal - Number(onlineAmount || 0))}
											onApply={(totalCash) => {
												setCashAmount(totalCash);
												toast.success(`Cash applied: ₹${totalCash.toLocaleString("en-IN")}`);
											}}
											title={locale === "hi" ? "नकद नोट गिनें (Cash Counter)" : "Driver Cash Notes Counter"}
										/>

										{/* Quick Short-Payment Mode Helper Buttons & Custom Amount Input */}
										<div className="flex flex-wrap items-center gap-1.5 pt-1">
											<span className="text-[11px] font-semibold text-muted-foreground mr-1">
												{locale === "hi" ? "कम भुगतान (उधार):" : "Short Payment / Credit:"}
											</span>
											{[1, 2, 4, 5, 10, 20, 50].map((lessAmt) => (
												<button
													key={lessAmt}
													type="button"
													onClick={() => {
														const targetCash = Math.max(0, finalTotal - lessAmt);
														setCashAmount(targetCash);
														setOnlineAmount(0);
														setPaymentDifferenceCategory(
															locale === "hi"
																? `₹${lessAmt} कम दिया (Customer paid ₹${lessAmt} less)`
																: `Customer paid ₹${lessAmt} less`,
														);
														setPaymentDifferenceReason(
															locale === "hi"
																? `ग्राहक ने ₹${lessAmt} कम दिए (खुले पैसे नहीं थे / बाद में देंगे)`
																: `Customer did not have ₹${lessAmt} change / promised to pay later`,
														);
													}}
													className="rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-900 transition-colors hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
												>
													-₹{lessAmt}
												</button>
											))}

											{/* Custom Random Short Amount Input */}
											<div className="flex items-center gap-1 ml-auto">
												<span className="text-[10px] text-amber-800 dark:text-amber-300 font-bold">
													{locale === "hi" ? "कस्टम ₹ कम:" : "Custom -₹:"}
												</span>
												<Input
													type="number"
													min="0.01"
													step="any"
													placeholder="₹ कम"
													className="h-6 w-16 text-[11px] font-mono px-1 py-0 bg-white dark:bg-slate-950 border-amber-400 dark:border-amber-600 focus-visible:ring-1"
													onChange={(e) => {
														const customLess = Number(e.target.value);
														if (customLess > 0) {
															const targetCash = Math.max(0, Math.round((finalTotal - customLess) * 100) / 100);
															setCashAmount(targetCash);
															setOnlineAmount(0);
															setPaymentDifferenceCategory(
																locale === "hi"
																	? `₹${customLess} कम दिया`
																	: `Customer paid ₹${customLess} less`,
															);
															setPaymentDifferenceReason(
																locale === "hi"
																	? `ग्राहक ने ₹${customLess} कम दिए (बकाया / बाद में भुगतान करेंगे)`
																	: `Customer paid ₹${customLess} less (pending balance / promised later)`,
															);
														}
													}}
												/>
											</div>
										</div>

										<div className="grid grid-cols-2 gap-3 pt-1">
											<div className="space-y-1">
												<div className="flex items-center justify-between gap-1">
													<Label className="text-muted-foreground text-[11px] font-semibold">
														{locale === "hi" ? "नकद प्राप्त (₹ Cash)" : "Cash Received (₹)"}
													</Label>
													<button
														type="button"
														onClick={() => setCashCounterOpen(true)}
														className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 hover:underline dark:text-emerald-400"
														title="Count cash notes"
													>
														<Banknote className="h-3 w-3" />
														{locale === "hi" ? "नोट गिनें" : "Count Notes"}
													</button>
												</div>
												<Input
													type="number"
													value={cashAmount || ""}
													onChange={(e) => handleCashChange(e.target.value)}
													placeholder="0"
													className="font-mono text-sm h-9"
												/>
											</div>
											<div className="space-y-1">
												<Label className="text-muted-foreground text-[11px] font-semibold">
													{locale === "hi" ? "ऑनलाइन / UPI प्राप्त (₹)" : "Online / UPI (₹)"}
												</Label>
												<Input
													type="number"
													value={onlineAmount || ""}
													onChange={(e) => handleOnlineChange(e.target.value)}
													placeholder="0"
													className="font-mono text-sm h-9"
												/>
											</div>
										</div>

										{/* Balance Status */}
										<div className="flex items-center justify-between rounded-lg bg-muted/60 p-2.5 font-bold text-xs">
											<span>{locale === "hi" ? "भुगतान स्थिति:" : "Payment Balance:"}</span>
											<span
												className={
													Math.abs(remainingBalance) <= 0.01
														? "text-emerald-600 font-bold"
														: remainingBalance > 0
															? "font-bold text-amber-600"
															: "font-bold text-blue-600"
												}
											>
												{Math.abs(remainingBalance) <= 0.01
													? locale === "hi" ? "✓ पूर्ण भुगतान प्राप्त" : "✓ Paid in Full"
													: remainingBalance > 0
														? `₹${remainingBalance} ${locale === "hi" ? "बकाया (Pending)" : "Pending / Short"}`
														: `+₹${Math.abs(remainingBalance)} ${locale === "hi" ? "अग्रिम जमा (Advance Credit)" : "Extra / Advance Credit"}`}
											</span>
										</div>

										{/* Mandatory Reason for Payment Discrepancy (Short or Extra) */}
										{Math.abs(remainingBalance) > 0.01 && (
											<div className="rounded-lg border border-amber-300 bg-amber-50/50 p-3 space-y-2 dark:border-amber-800 dark:bg-amber-950/30">
												<div className="flex items-center justify-between">
													<Label className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
														<span>⚠️</span>
														<span>
															{remainingBalance > 0
																? locale === "hi"
																	? "बकाया राशि का कारण (अनिवार्य)"
																	: "Reason for Short Payment (Mandatory)"
																: locale === "hi"
																	? "अतिरिक्त/एडवांस राशि का कारण (अनिवार्य)"
																	: "Reason for Extra Payment (Mandatory)"}
														</span>
													</Label>
													<span className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">
														{remainingBalance > 0 ? "Ledger Debit" : "Customer Credit"}
													</span>
												</div>

												{/* Preset Quick Reason Buttons */}
												<div className="flex flex-wrap gap-1.5">
													{(remainingBalance > 0
														? [
																"खुले ₹4 नहीं थे (Change issue)",
																"उधार (Customer promised payment later)",
																"Customer did not have sufficient cash",
																"Customer did not have change (खुले पैसे नहीं थे)",
																"Customer claims an item was missing",
																"Payment dispute",
															]
														: [
																"Customer intentionally paid an advance",
																"Previous outstanding adjustment",
																"Customer paid extra by mistake",
																"Customer rounded off bill upward",
															]
													).map((preset) => (
														<button
															key={preset}
															type="button"
															onClick={() => {
																setPaymentDifferenceCategory(preset);
																setPaymentDifferenceReason(preset);
															}}
															className={`rounded-md px-2 py-1 text-[10px] font-medium transition-all ${
																paymentDifferenceReason === preset
																	? "bg-amber-600 text-white font-bold"
																	: "bg-white border border-amber-200 text-amber-900 hover:bg-amber-100 dark:bg-slate-900 dark:border-amber-800 dark:text-amber-200"
															}`}
														>
															{preset}
														</button>
													))}
												</div>

												<Input
													value={paymentDifferenceReason}
													onChange={(e) => setPaymentDifferenceReason(e.target.value)}
													placeholder={
														remainingBalance > 0
															? locale === "hi"
																? "कम भुगतान का स्पष्ट कारण दर्ज करें..."
																: "Enter detailed reason for short payment..."
															: locale === "hi"
																? "अतिरिक्त/एडवांस भुगतान का कारण दर्ज करें..."
																: "Enter reason for extra/advance payment..."
													}
													className="text-xs h-8 bg-white dark:bg-slate-950 border-amber-300 dark:border-amber-700"
												/>
												<p className="text-[10px] text-amber-800 dark:text-amber-300">
													{remainingBalance > 0
														? `ℹ️ यह बकाया ₹${remainingBalance} ग्राहक के लेजर में जुड़ेगा और उनके अगले इनवॉइस में ऑटोमैटिक फॉरवर्ड होगा।`
														: `ℹ️ यह अतिरिक्त ₹${Math.abs(remainingBalance)} ग्राहक के एडवांस क्रेडिट में जुड़ेगा और उनके अगले इनवॉइस में स्वतः घट जाएगा।`}
												</p>
											</div>
										)}
									</div>

									<DeliveryProofCapture
										value={deliveryProofUrl}
										onChange={setDeliveryProofUrl}
										locale={locale}
									/>
								</CardContent>

								<CardFooter className="rounded-b-lg border-t bg-muted/20 p-4">
									<Button
										className="w-full gap-2 bg-blue-600 text-white hover:bg-blue-700 font-bold text-sm h-10 shadow-xs"
										disabled={submitHandover.isPending}
										onClick={handleSubmitHandover}
									>
										{submitHandover.isPending ? (
											<RefreshCw className="h-4 w-4 animate-spin" />
										) : (
											<CheckCircle className="h-4 w-4" />
										)}
										{locale === "hi" ? "हैंडओवर पूर्ण करें एवं रसीद जारी करें" : "Complete Handover & Issue Bill"}
									</Button>
								</CardFooter>
							</Card>
						</div>

						{/* Mobile Sticky Bottom Floating Bill Bar (Phone-First Handover Experience) */}
						<div
							className="fixed bottom-[max(3.8rem,env(safe-area-inset-bottom,0px))] left-0 right-0 z-30 border-t border-blue-200 bg-white/95 p-3 shadow-2xl backdrop-blur-md md:hidden dark:border-blue-900 dark:bg-gray-900/95"
						>
							<div className="flex items-center justify-between gap-3">
								<div>
									<div className="text-[11px] font-medium text-muted-foreground">
										{locale === "hi" ? "कुल देय राशि" : "Total Payable"} (
										{items.filter((i) => i.checked).length}/{items.length})
									</div>
									<div className="font-mono text-xl font-extrabold text-blue-600 dark:text-blue-400">
										₹{finalTotal}
									</div>
								</div>

								<div className="flex items-center gap-2">
									<Button
										type="button"
										variant="outline"
										size="sm"
										className="min-h-[44px] border-blue-300 text-blue-700 dark:border-blue-700 dark:text-blue-300 text-xs font-semibold px-3"
										onClick={() => setExtraModalOpen(true)}
									>
										<Plus className="h-4 w-4 mr-0.5" />
										{locale === "hi" ? "वैन स्टॉक" : "Van Stock"}
									</Button>

									<Button
										type="button"
										className="min-h-[44px] min-w-[110px] bg-blue-600 text-white hover:bg-blue-700 font-bold text-xs shadow-md active:scale-95 flex items-center justify-center gap-1.5"
										onClick={() => {
											document
												.getElementById("live-invoice-summary")
												?.scrollIntoView({ behavior: "smooth" });
										}}
									>
										<span>{locale === "hi" ? "बिल भरें" : "Collect"}</span>
										<ChevronRight className="h-4 w-4" />
									</Button>
								</div>
							</div>
						</div>
					</div>
				)}
			</div>

			{/* ── POS-Standard Billing Checkout Overlay (A4 Sheet / 80mm Thermal & Sharing) ── */}
			{billModalOpen && (
				<SaleCompletionScreen
					order={{
						id: (activeStop?.orderIds?.[0] ||
							activeStop?.orderId ||
							Date.now().toString().slice(-6)) as any,
						createdAt: new Date().toISOString(),
						items: items
							.filter(
								(i) =>
									Boolean(i.checked) &&
									(Number(i.deliveredQty) || 0) > 0,
							)
							.map((i) => ({
								id: i.id,
								name: i.name,
								productName: i.name,
								qty: Number(i.deliveredQty) || 0,
								price: String(i.price),
							})),
						total: finalTotal,
						subtotal: originalTotal,
						discount: totalEffectiveDiscount,
						discountReason: effectiveDiscountReason || undefined,
						otherCharges: totalEffectiveExtraCharges,
						otherChargesReason: effectiveExtraChargesReason || undefined,
						payments: [
							...(cashAmount > 0
								? [{ methodId: 1, amount: String(cashAmount) }]
								: []),
							...(onlineAmount > 0
								? [{ methodId: 3, amount: String(onlineAmount) }]
								: []),
						],
						cashierName: dashboardData?.driverName || "Driver Staff",
						customerName:
							activeStop?.customerName &&
							activeStop.customerName !== "Customer"
								? activeStop.customerName
								: "Customer",
						customerPhone:
							activeStop?.phone && activeStop.phone !== "N/A"
								? activeStop.phone
								: "N/A",
						address:
							activeStop?.address && activeStop.address !== "N/A"
								? activeStop.address
								: "Delivery Address",
					}}
					onNewSale={handleDoneBill}
				/>
			)}

			{/* ── Add Extra Van Item Modal ──────────────────────────────────────── */}
			<Dialog open={extraModalOpen} onOpenChange={setExtraModalOpen}>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2">
							<Package className="h-5 w-5 text-blue-600" />
							{locale === "hi"
								? "मौके पर अतिरिक्त सामान जोड़ें (Van Stock)"
								: "Add On-the-spot Items (Van Stock)"}
						</DialogTitle>
						<DialogDescription className="text-xs">
							{locale === "hi"
								? "ट्रक में मौजूद अतिरिक्त सामान को ग्राहक के लाइव बिल में शामिल करने के लिए चुनें।"
								: "Select one or multiple extra inventory items carried in the truck buffer stock to add to customer's live bill."}
						</DialogDescription>
					</DialogHeader>

					<div className="space-y-4 py-2">
						<div className="space-y-1.5">
							<div className="flex items-center justify-between font-semibold text-foreground text-xs">
								<span>{locale === "hi" ? "उपलब्ध वैन बफ़र सामान" : "Available Truck Buffer Items"}</span>
								<span className="font-normal text-[11px] text-blue-600">
									{locale === "hi" ? "शामिल करने के लिए चेक करें" : "Check items to include"}
								</span>
							</div>

							<div className="grid max-h-72 gap-2.5 overflow-y-auto rounded-lg border bg-muted/20 p-2">
								{availableVanItems.length === 0 ? (
									<div className="py-8 px-4 text-center rounded-lg border border-dashed text-xs text-muted-foreground bg-muted/10">
										<Package className="mx-auto mb-2 h-7 w-7 opacity-30 text-blue-500" />
										<p className="font-semibold text-sm text-foreground">
											{locale === "hi"
												? "वैन में कोई अतिरिक्त बफ़र या रिटर्न सामान नहीं है"
												: "No buffer stock or returned items in vehicle"}
										</p>
										<p className="mt-1 text-muted-foreground text-[11px] max-w-xs mx-auto">
											{locale === "hi"
												? "जब वेयरहाउस पुटर अतिरिक्त सामान लोड करता है या किसी ग्राहक स्टॉप पर सामान लौटाया जाता है, तो वह सीधे यहाँ उपलब्ध होगा।"
												: "When putter loads buffer stock or when a customer refuses/returns items at previous delivery stops, they will automatically appear here."}
										</p>
									</div>
								) : (
									availableVanItems.map((truckItem) => {
										const key = String(truckItem.id);
										const isSelected = !!selectedTruckItems[key];
										const qty = selectedTruckItems[key] || 1;
										const isReturn = truckItem.source === "customer_return";
										return (
											<div
												key={key}
												className={`space-y-2 rounded-lg border p-3 text-xs transition-all ${
													isSelected
														? "border-blue-500 bg-card shadow-xs"
														: "border-border bg-card/60 hover:border-border"
												}`}
											>
												<div className="flex items-center justify-between gap-2">
													<label className="flex flex-1 cursor-pointer items-start space-x-2.5">
														<input
															type="checkbox"
															checked={isSelected}
															onChange={() => toggleTruckItem(key)}
															className="h-4 w-4 mt-0.5 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
														/>
														<div>
															<span className="font-semibold text-foreground">
																{truckItem.name}
															</span>
															<div className="flex flex-wrap items-center gap-1.5 mt-0.5">
																{isReturn ? (
																	<span className="inline-flex items-center rounded border border-amber-300 bg-amber-50 px-1.5 py-0.2 text-[10px] font-bold text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
																		🔄 {locale === "hi" ? "ग्राहक रिटर्न" : "Customer Return"}
																		{truckItem.customerName ? ` (${truckItem.customerName})` : ""}
																	</span>
																) : (
																	<span className="inline-flex items-center rounded border border-blue-300 bg-blue-50 px-1.5 py-0.2 text-[10px] font-semibold text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
																		📦 {locale === "hi" ? "वैन बफ़र" : "Van Buffer"}
																	</span>
																)}
																{truckItem.reason && (
																	<span className="text-[10px] text-muted-foreground line-clamp-1">
																		{truckItem.reason}
																	</span>
																)}
																<span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
																	({truckItem.availableQty} available)
																</span>
															</div>
														</div>
													</label>
													<span className="font-bold font-mono text-foreground shrink-0">
														₹{truckItem.price} / unit
													</span>
												</div>

												{isSelected && (
													<div className="flex items-center justify-between border-t pt-1.5">
														<span className="text-[11px] text-muted-foreground">
															{locale === "hi" ? "जोड़ी जाने वाली मात्रा:" : "Quantity to add:"}
														</span>
														<div className="flex items-center space-x-1.5">
															<Button
																type="button"
																variant="outline"
																size="icon"
																className="h-6 w-6"
																onClick={() =>
																	updateTruckItemQty(key, -1)
																}
															>
																<Minus className="h-3 w-3" />
															</Button>
															<DecimalQtyInput
																value={qty}
																max={truckItem.availableQty || 999}
																onChange={(val) => {
																	setSelectedTruckItems((prev) => ({
																		...prev,
																		[key]: Math.max(0.1, val),
																	}));
																}}
																className="w-12 text-center font-bold font-mono text-xs text-foreground bg-transparent border-0 focus:outline-none focus:ring-1 focus:ring-blue-500 rounded py-0.5"
															/>
															<Button
																type="button"
																variant="outline"
																size="icon"
																className="h-6 w-6"
																disabled={qty >= (truckItem.availableQty || 999)}
																onClick={() =>
																	updateTruckItemQty(key, 1)
																}
															>
																<Plus className="h-3 w-3" />
															</Button>
														</div>
													</div>
												)}
											</div>
										);
									})
								)}
							</div>
						</div>

						{/* Selection Summary */}
						{Object.keys(selectedTruckItems).length > 0 && (
							<div className="flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50 p-3 font-semibold text-blue-900 text-xs dark:bg-blue-950/40 dark:text-blue-100">
								<span>
									{Object.keys(selectedTruckItems).length} item(s) selected
								</span>
								<span className="font-mono text-sm">
									Subtotal: ₹
									{Object.entries(selectedTruckItems).reduce(
										(acc, [idStr, qty]) => {
											const item = availableVanItems.find(
												(t) => String(t.id) === idStr,
											);
											return acc + (item ? Number(item.price) * qty : 0);
										},
										0,
									)}
								</span>
							</div>
						)}
					</div>

					<DialogFooter>
						<Button variant="outline" onClick={() => setExtraModalOpen(false)}>
							{locale === "hi" ? "रद्द करें" : "Cancel"}
						</Button>
						<Button
							disabled={Object.keys(selectedTruckItems).length === 0}
							onClick={handleAddMultipleTruckItemsToBill}
							className="gap-1.5 bg-blue-600 text-white hover:bg-blue-700 font-semibold"
						>
							{locale === "hi"
								? `चुने गए (${Object.keys(selectedTruckItems).length}) लाइव बिल में जोड़ें`
								: `Add Selected (${Object.keys(selectedTruckItems).length}) to Live Bill`}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
}
