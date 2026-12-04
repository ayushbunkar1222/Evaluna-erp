"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
	AlertCircle,
	AlertTriangle,
	Calendar,
	Camera,
	ChevronDown,
	ChevronUp,
	Clock,
	Edit3,
	IndianRupee,
	Info,
	Layers,
	Loader2,
	MapPin,
	Minus,
	PauseCircle,
	Percent,
	Plus,
	PlusCircle,
	RotateCcw,
	Route,
	Search,
	ShoppingCart,
	Sparkles,
	Tag,
	Trash2,
	User,
	Wifi,
	WifiOff,
	X,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale } from "next-intl";
import {
	Suspense,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { PaymentModal } from "@/components/pos/payment-modal";
import { SaleCompletionScreen } from "@/components/pos/SaleCompletionScreen";
import { WarehouseOffersModal } from "@/components/pos/warehouse-offers-modal";
import { VoiceSearchButton } from "@/components/ui/VoiceSearchButton";

const CameraBarcodeScannerModal = dynamic(
	() =>
		import("@/components/ui/CameraBarcodeScannerModal").then(
			(m) => m.CameraBarcodeScannerModal,
		),
	{ ssr: false },
);
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
	AnimatedButton,
	AnimatedCard,
	PageTransition,
	StaggerItem,
	StaggerList,
} from "@/lib/animations";
import { offlineDb, queueOfflineOrder } from "@/lib/offline-db";
import { playScanBeep } from "@/lib/sound-feedback";
import { trpc } from "@/lib/trpc/client";
import { calculateEffectivePrice, findMatchingSlab, getOfferCountdown, isQuantityInSlab, type PricingSlab } from "@/lib/pricing/slab-pricing";

export function getItemPriceForQty(
	item: any,
	qty: number,
	customBillDate?: string,
): {
	price: string;
	appliedSlab: any | null;
	isSlabApplied: boolean;
	slabSavings: number;
} {
	const rawBase = item.originalPrice ?? item.baseSellingPrice ?? item.price ?? 0;
	const basePrice = Number(rawBase) || 0;
	const slabs = item.slabs || [];

	if (slabs.length > 0 && qty > 0) {
		const result = calculateEffectivePrice({
			regularPrice: basePrice,
			slabs,
			quantity: qty,
			targetDate: customBillDate || undefined,
		});

		if (result.isSlabApplied) {
			return {
				price: result.unitPrice.toFixed(2),
				appliedSlab: result.appliedSlab,
				isSlabApplied: true,
				slabSavings: result.savingsPerUnit,
			};
		}
	}

	// Daily discount offer takes precedence if no slab matched or if active
	if (item.hasDailyOffer && item.offerPrice) {
		return {
			price: Number(item.offerPrice).toFixed(2),
			appliedSlab: null,
			isSlabApplied: false,
			slabSavings: 0,
		};
	}

	return {
		price: Number(item.price || basePrice).toFixed(2),
		appliedSlab: null,
		isSlabApplied: false,
		slabSavings: 0,
	};
}

// Reusable Devanagari Parser to localize dynamic product content
export function getLocalizedProductName(name: string, locale: string): string {
	if (!name) return "";

	if (locale !== "hi") {
		// When viewing in English (or non-Hindi), strip out Hindi/Devanagari characters and empty parentheses
		// so that English product details and prices (e.g. "Rs 10") are cleanly visible without truncation.
		let res = name.replace(/\s*\([\s\u0900-\u097F]+\)\s*/g, " ");
		res = res.replace(/[\u0900-\u097F]+/g, "");
		res = res.replace(/\(\s+/g, "(").replace(/\s+\)/g, ")");
		res = res.replace(/\(\s*\)/g, "");
		res = res.replace(/\s+/g, " ").replace(/\s*,/g, ",").trim();
		return res || name;
	}

	// Try extracting Hindi inside parentheses, e.g. "Mishri (मिश्री)"
	const match = name.match(/\(([^)]*[\u0900-\u097F][^)]*)\)/);
	if (match && match[1]) {
		return match[1].trim();
	}

	// Translation Dictionary Fallback for pre-seeded product datasets
	const productTranslations: Record<string, string> = {
		"Farari Spicy Namkeen": "फरार तीखा नमकीन",
		Sprite: "स्प्राइट",
		Maaza: "माज़ा",
		Mishri: "मिश्री",
		Revdi: "रेवड़ी",
		pepsi: "पेप्सी",
		"pepsi rs1": "पेप्सी ₹1",
		"Harish Chips": "हरीश चिप्स",
		"Balaji Oil": "बालाजी तेल",
		Appy: "एप्पी",
		"Swastik Toor Dal": "स्वस्तिक तूर दाल",
		"Ghadhi 1kg Sack": "घड़ी १ किलो बोरी",
		"Target Mango": "टारगेट आम",
		"moongfali kacche dane": "मूँगफली कच्चे दाने",
		"sikhe dane": "सीखे दाने",
	};

	for (const [eng, hin] of Object.entries(productTranslations)) {
		if (name.toLowerCase().includes(eng.toLowerCase())) {
			return hin;
		}
	}

	return name;
}

const DISCOUNT_PRESET_REASONS = [
	"Loyal Customer Discount (नियमित ग्राहक)",
	"Bulk Quantity Purchase (थोक खरीद छूट)",
	"Special Scheme / Festive Offer (विशेष स्कीम / ऑफर)",
	"Manager Approved Discount (मैनेजर अनुमति)",
	"Damaged / Defective Packaging (पैकेजिंग क्षति)",
	"Round-off / Price Adjustment (राउंड-ऑफ छूट)",
	"Custom / Other Reason",
];

const EXTRA_CHARGES_PRESET_REASONS = [
	"Delivery / Transport Charge (होम डिलीवरी / भाड़ा)",
	"Carton & Packaging Fee (पैकिंग एवं बॉक्स शुल्क)",
	"Loading & Unloading Handling (लोडिंग / अनलोडिंग शुल्क)",
	"Urgent / Night Dispatch (तत्काल डिस्पैच शुल्क)",
	"Cold Storage & Special Care (कोल्ड स्टोरेज शुल्क)",
	"Custom / Other Charge",
];

function ScrollableQtyInput({
	qty,
	unit,
	onChange,
	onIncrement,
	onDecrement,
	className = "",
}: {
	qty: number;
	unit?: string | null;
	onChange: (val: number) => void;
	onIncrement: () => void;
	onDecrement: () => void;
	className?: string;
}) {
	const ref = useRef<HTMLDivElement>(null);
	const inputRef = useRef<HTMLInputElement>(null);
	const [textValue, setTextValue] = useState(String(qty));
	const [isEditing, setIsEditing] = useState(false);

	useEffect(() => {
		if (!isEditing) {
			setTextValue(String(qty));
		}
	}, [qty, isEditing]);

	useEffect(() => {
		const el = ref.current;
		if (!el) return;

		const handleWheel = (e: WheelEvent) => {
			e.preventDefault();
			e.stopPropagation();
			if (e.deltaY < 0) {
				onIncrement();
			} else if (e.deltaY > 0) {
				onDecrement();
			}
		};

		el.addEventListener("wheel", handleWheel, { passive: false });
		return () => {
			el.removeEventListener("wheel", handleWheel);
		};
	}, [onIncrement, onDecrement]);

	const commit = () => {
		setIsEditing(false);
		const parsed = Number.parseFloat(textValue.trim());
		if (isNaN(parsed) || parsed <= 0) {
			onChange(0);
		} else {
			onChange(Math.round(parsed * 1000) / 1000);
		}
	};

	return (
		<div
			ref={ref}
			data-lenis-prevent
			title="Click to type number manually, or scroll mouse wheel to adjust (1, 2, 3...)"
			className={className}
			onClick={(e) => {
				e.stopPropagation();
				inputRef.current?.focus();
				inputRef.current?.select();
			}}
		>
			<span className="select-none text-[9px] opacity-50">↕</span>
			<input
				ref={inputRef}
				type="text"
				inputMode="decimal"
				value={textValue}
				onFocus={(e) => {
					setIsEditing(true);
					e.target.select();
				}}
				onChange={(e) => {
					const val = e.target.value;
					if (/^\d*\.?\d*$/.test(val)) {
						setTextValue(val);
						const parsed = Number.parseFloat(val);
						if (!isNaN(parsed) && parsed > 0) {
							onChange(Math.round(parsed * 1000) / 1000);
						}
					}
				}}
				onBlur={commit}
				onKeyDown={(e) => {
					if (e.key === "Enter") {
						e.currentTarget.blur();
					} else if (e.key === "ArrowUp") {
						e.preventDefault();
						onIncrement();
					} else if (e.key === "ArrowDown") {
						e.preventDefault();
						onDecrement();
					}
				}}
				onClick={(e) => e.stopPropagation()}
				className="w-9 min-w-0 cursor-text rounded border-none bg-transparent p-0 text-center font-bold font-mono text-emerald-950 text-xs outline-none focus:bg-white dark:text-emerald-100 dark:focus:bg-gray-900"
			/>
			{unit && unit !== "Pcs" && (
				<span className="shrink-0 select-none font-normal text-[10px] opacity-80">
					{unit}
				</span>
			)}
		</div>
	);
}

function WheelStepperWrapper({
	children,
	onIncrement,
	onDecrement,
	className = "",
}: {
	children: React.ReactNode;
	onIncrement: () => void;
	onDecrement: () => void;
	className?: string;
}) {
	const ref = useRef<HTMLDivElement>(null);

	useEffect(() => {
		const el = ref.current;
		if (!el) return;

		const handleWheel = (e: WheelEvent) => {
			e.preventDefault();
			e.stopPropagation();
			if (e.deltaY < 0) {
				onIncrement();
			} else if (e.deltaY > 0) {
				onDecrement();
			}
		};

		el.addEventListener("wheel", handleWheel, { passive: false });
		return () => {
			el.removeEventListener("wheel", handleWheel);
		};
	}, [onIncrement, onDecrement]);

	return (
		<div
			ref={ref}
			data-lenis-prevent
			title="Scroll mouse wheel up/down to adjust quantity"
			className={className}
		>
			{children}
		</div>
	);
}

function POSContent() {
	const locale = useLocale();
	const router = useRouter();
	const searchParams = useSearchParams();
	const utils = trpc.useUtils();

	// State declarations
	const [cart, setCart] = useState<any[]>([]);
	const [search, setSearch] = useState("");
	const [debouncedSearch, setDebouncedSearch] = useState("");
	const [scannerOpen, setScannerOpen] = useState(false);
	const [isRepeatingOrder, setIsRepeatingOrder] = useState(false);
	const searchInputRef = useRef<HTMLInputElement | null>(null);
	const [draftRecovery, setDraftRecovery] = useState<{
		cart: any[];
		customerDetails?: any;
	} | null>(null);
	const [savedCombos, setSavedCombos] = useState<
		Array<{ name: string; items: Array<{ id: number; qty: number }> }>
	>([]);
	const [savingCombo, setSavingCombo] = useState(false);
	const [comboNameInput, setComboNameInput] = useState("");
	const [selectedCategory, setSelectedCategory] = useState<string>("all");
	const [isOffline, setIsOffline] = useState(false);
	const [customerModalOpen, setCustomerModalOpen] = useState(
		() =>
			typeof window !== "undefined" &&
			!new URLSearchParams(window.location.search).get("resume") &&
			!new URLSearchParams(window.location.search).get("clone"),
	);
	const [paymentModalOpen, setPaymentModalOpen] = useState(false);
	const [lastCompletedOrder, setLastCompletedOrder] = useState<any>(null);
	const [customerDetails, setCustomerDetails] = useState<{
		customerId?: number;
		customerName?: string;
		customerPhone?: string;
		shopName?: string;
		address?: string;
		routeId?: number;
		routeName?: string;
	}>({});
	const [lastPayments, setLastPayments] = useState<any[]>([]);
	const [activeMobileTab, setActiveMobileTab] = useState<"catalog" | "cart">(
		"catalog",
	);
	const [customBillDate, setCustomBillDate] = useState<string>(""); // YYYY-MM-DD backdate or empty for real time
	const [resumedOrderId, setResumedOrderId] = useState<number | null>(() => {
		if (typeof window !== "undefined") {
			const res = new URLSearchParams(window.location.search).get("resume");
			return res ? Number(res) : null;
		}
		return null;
	});

	// Discount state
	const [discountAmount, setDiscountAmount] = useState<number>(0);
	const [discountType, setDiscountType] = useState<"fixed" | "percent">(
		"fixed",
	);
	const [discountReason, setDiscountReason] = useState<string>("");
	const [discountModalOpen, setDiscountModalOpen] = useState(false);

	// Warehouse Daily Offers Modal State & Count
	const [warehouseOffersOpen, setWarehouseOffersOpen] = useState(false);
	const { data: dailyOffersData } = trpc.discounts.listDailyOffers.useQuery(
		{
			date: customBillDate || new Date().toISOString().split("T")[0],
			status: "active",
		},
		{
			staleTime: 5 * 60 * 1000,
			gcTime: 15 * 60 * 1000,
			refetchOnWindowFocus: false,
			refetchOnMount: false,
		},
	);
	const activeOffersCount = dailyOffersData?.length || 0;

	// Temp state in Discount modal
	const [tempDiscountVal, setTempDiscountVal] = useState<string>("");
	const [tempDiscountType, setTempDiscountType] = useState<"fixed" | "percent">(
		"fixed",
	);
	const [tempDiscountReason, setTempDiscountReason] = useState<string>("");
	const [tempCustomDiscountReason, setTempCustomDiscountReason] =
		useState<string>("");

	// Extra charges state
	const [extraChargesAmount, setExtraChargesAmount] = useState<number>(0);
	const [extraChargesReason, setExtraChargesReason] = useState<string>("");
	const [extraChargesModalOpen, setExtraChargesModalOpen] = useState(false);

	// Temp state in Extra charges modal
	const [tempExtraVal, setTempExtraVal] = useState<string>("");
	const [tempExtraReason, setTempExtraReason] = useState<string>("");
	const [tempCustomExtraReason, setTempCustomExtraReason] =
		useState<string>("");
	const checkingOutRef = useRef(false);
	const checkoutIdempotencyKeyRef = useRef<string | null>(null);

	// Summary Breakdown Accordion toggle state (collapsed on mobile by default to maximize space for items)
	const [showSummaryDetails, setShowSummaryDetails] = useState<boolean>(() => {
		if (typeof window !== "undefined") {
			return window.innerWidth >= 768;
		}
		return true;
	});

	// Product Details Modal state
	const [detailsProduct, setDetailsProduct] = useState<any | null>(null);

	// URL Params
	const completedOrderIdParam = searchParams.get("completedOrderId");
	const completedOrderId = completedOrderIdParam
		? Number.parseInt(completedOrderIdParam, 10)
		: null;
	const resumeId = searchParams.get("resume");
	const cloneId = searchParams.get("clone");
	const sourceOrderId = resumeId || cloneId;
	const returnUrlParam = searchParams.get("returnUrl");
	const [activeReturnUrl, setActiveReturnUrl] = useState<string | null>(null);

	useEffect(() => {
		if (returnUrlParam) {
			setActiveReturnUrl(returnUrlParam);
		} else if (completedOrderIdParam) {
			setActiveReturnUrl("/sales/orders");
		}
	}, [returnUrlParam, completedOrderIdParam]);

	// 150ms debounce on search to prevent running filter on every keystroke
	useEffect(() => {
		const timer = setTimeout(() => setDebouncedSearch(search), 150);
		return () => clearTimeout(timer);
	}, [search]);

	// Queries
	const { data: fetchedCompletedOrder } = trpc.orders.get.useQuery(
		{ id: completedOrderId ?? 0 },
		{ enabled: !!completedOrderId },
	);

	const { data: resumeOrder } = trpc.orders.get.useQuery(
		{ id: Number(sourceOrderId) },
		{ enabled: !!sourceOrderId },
	);

	const { data: catalog, isLoading } = trpc.pos.catalog.useQuery(undefined, {
		staleTime: 15 * 1000, // 15s client cache — refreshes on mount so Warehouse updates appear immediately
		gcTime: 15 * 60 * 1000,
		refetchOnWindowFocus: false,
		refetchOnMount: "always",
	});

	const { data: salesSummary } = trpc.orders.getDashboardSummary.useQuery(
		undefined,
		{
			staleTime: 5 * 60 * 1000,
			refetchOnWindowFocus: false,
		},
	);

	const { data: selectedCustomerRecord } = trpc.customers.get.useQuery(
		{ id: customerDetails?.customerId || 0 },
		{
			enabled: !!customerDetails?.customerId,
			staleTime: 5 * 60 * 1000,
			refetchOnWindowFocus: false,
		},
	);

	const [effectiveCatalog, setEffectiveCatalog] = useState<any[]>([]);

	useEffect(() => {
		if (catalog && catalog.length > 0) {
			setEffectiveCatalog(catalog);
			offlineDb.products
				.clear()
				.then(() => {
					offlineDb.products.bulkPut(catalog);
				})
				.catch((err) => console.warn("Failed to cache products:", err));
		} else {
			offlineDb.products
				.toArray()
				.then((offlineProducts) => {
					if (offlineProducts && offlineProducts.length > 0) {
						setEffectiveCatalog(offlineProducts);
					}
				})
				.catch((err) => console.warn("Failed to load offline products:", err));
		}
	}, [catalog]);

	const displayCatalog = useMemo(
		() => (effectiveCatalog.length > 0 ? effectiveCatalog : catalog || []),
		[effectiveCatalog, catalog],
	);

	// Pre-compute search key ONCE when catalog loads — prioritizes product name, Hindi name, SKU, Barcode, ID
	// Note: Category is excluded from name search so typing "Besan" only matches Besan products, not every product in "Dal, Chawal, Besan" category.
	const searchableCatalog = useMemo(
		() =>
			displayCatalog.map((p: any) => ({
				...p,
				_nameKey: [
					p.name || "",
					getLocalizedProductName(p.name || "", "hi"),
					p.sku || "",
					p.barcode || "",
					String(p.id),
				]
					.join(" ")
					.toLowerCase(),
				_categoryKey: (p.category || "").toLowerCase(),
			})),
		[displayCatalog],
	);

	// Mutations
	const deleteHoldBillMutation = trpc.orders.delete.useMutation();

	// Calculations
	const subtotal = useMemo(
		() =>
			cart.reduce(
				(acc, item) => acc + Number.parseFloat(item.price) * item.qty,
				0,
			),
		[cart],
	);

	const totalCartQuantity = useMemo(
		() => cart.reduce((sum, item) => sum + (Number(item.qty) || 0), 0),
		[cart],
	);

	const discountValue = useMemo(() => {
		if (!discountAmount || discountAmount <= 0) return 0;
		if (discountType === "percent") {
			return Math.min(subtotal, (subtotal * discountAmount) / 100);
		}
		return Math.min(subtotal, discountAmount);
	}, [subtotal, discountAmount, discountType]);

	const extraChargesValue = useMemo(() => {
		return Math.max(0, extraChargesAmount || 0);
	}, [extraChargesAmount]);

	const total = Math.max(0, subtotal - discountValue + extraChargesValue);

	// Translations Dictionary
	const t = {
		posTitle: locale === "hi" ? "बिक्री केंद्र (POS)" : "Point of Sale",
		online: locale === "hi" ? "ऑनलाइन" : "Online",
		offline: locale === "hi" ? "ऑफ़लाइन" : "Offline",
		searchPlaceholder:
			locale === "hi"
				? "उत्पाद कोड (#), नाम या बारकोड से तुरंत खोजें…"
				: "Search by fast product # code, name or barcode…",
		currentOrder: locale === "hi" ? "वर्तमान आदेश (Cart)" : "Current Order",
		clear: locale === "hi" ? "साफ़ करें" : "Clear",
		emptyCart: locale === "hi" ? "कार्ट खाली है" : "Cart is empty",
		scanHint:
			locale === "hi"
				? "एक बारकोड स्कैन करें या उत्पाद पर क्लिक करें"
				: "Scan a barcode or click a product",
		unitLabel: locale === "hi" ? "प्रति इकाई" : "/ unit",
		subtotal: locale === "hi" ? "उप-योग (Subtotal)" : "Subtotal",
		discount: locale === "hi" ? "छूट (Discount)" : "Discount",
		editDiscount: locale === "hi" ? "छूट जोड़ें / बदलें" : "Edit Discount",
		extraCharges:
			locale === "hi" ? "अतिरिक्त शुल्क (Extra Charges)" : "Extra Charges",
		addExtraCharges:
			locale === "hi" ? "+ अतिरिक्त शुल्क जोड़ें" : "+ Add Extra Charge",
		total: locale === "hi" ? "कुल राशि (Total)" : "Total",
		holdBill: locale === "hi" ? "बिल होल्ड करें" : "Hold Bill",
		holding: locale === "hi" ? "होल्ड हो रहा है..." : "Holding...",
		payNow: locale === "hi" ? "भुगतान करें" : "Pay Now",
		processing: locale === "hi" ? "प्रक्रिया में..." : "Processing...",
		successMsg:
			locale === "hi"
				? "ऑर्डर सफलतापूर्वक संसाधित किया गया!"
				: "Order processed successfully!",
		failMsg: locale === "hi" ? "चेकआउट विफल रहा:" : "Checkout failed:",
		close: locale === "hi" ? "बंद करें" : "Close",
	};

	const checkoutMutation = trpc.pos.checkout.useMutation({
		onSuccess: (data) => {
			checkingOutRef.current = false;
			checkoutIdempotencyKeyRef.current = null;
			toast.success(t.successMsg);
			setLastCompletedOrder({
				id: data.id,
				createdAt: customBillDate
					? new Date(`${customBillDate}T12:00:00`).toISOString()
					: new Date().toISOString(),
				items: cart,
				total: total,
				subtotal: subtotal,
				discount: discountValue,
				discountReason: discountReason || undefined,
				otherCharges: extraChargesValue,
				otherChargesReason: extraChargesReason || undefined,
				payments: lastPayments,
				finance_status:
					data.finance_status ||
					(lastPayments && lastPayments.length > 0 ? "paid" : "pending"),
				...customerDetails,
			});
			setCart([]);
			setDiscountAmount(0);
			setDiscountReason("");
			setExtraChargesAmount(0);
			setExtraChargesReason("");
			setCustomBillDate("");
			setResumedOrderId(null);

			// Optimistically deduct sold quantities from in-memory & local POS catalog (0 catalog refetch compute!)
			const soldMap = new Map<number, number>();
			for (const item of cart) {
				soldMap.set(item.id, (soldMap.get(item.id) || 0) + Number(item.qty || 0));
			}
			if (soldMap.size > 0) {
				utils.pos.catalog.setData(undefined, (old) => {
					if (!old) return old;
					return old.map((p: any) => {
						const sold = soldMap.get(p.id);
						if (!sold) return p;
						const nextStock = Math.max(0, Number(p.qty_on_hand || 0) - sold);
						return {
							...p,
							qty_on_hand: nextStock,
							isOutOfStock: nextStock <= 0,
							isLowStock: nextStock > 0 && nextStock <= Number(p.reorder_level ?? 10),
						};
					});
				});
				setEffectiveCatalog((prev) =>
					prev.map((p: any) => {
						const sold = soldMap.get(p.id);
						if (!sold) return p;
						const nextStock = Math.max(0, Number(p.qty_on_hand || 0) - sold);
						return {
							...p,
							qty_on_hand: nextStock,
							isOutOfStock: nextStock <= 0,
							isLowStock: nextStock > 0 && nextStock <= Number(p.reorder_level ?? 10),
						};
					}),
				);
			}

			// Minimal background invalidation only for orders & cashbook (no full catalog refetch)
			setTimeout(() => {
				utils.orders.list.invalidate();
				utils.orders.getDashboardSummary.invalidate();
				utils.cashbook.getLedger.invalidate();
				utils.cashbook.getDailySummary.invalidate();
			}, 50);

			if (resumeId) {
				window.history.replaceState({}, "", "/sales/pos");
			}
		},
		onError: (err) => {
			checkingOutRef.current = false;
			toast.error(`${t.failMsg}: ${err.message}`);
		},
	});

	const suspendMutation = trpc.pos.suspendCart.useMutation({
		onSuccess: () => {
			toast.success("Bill put on hold!");
			setCart([]);
			setDiscountAmount(0);
			setDiscountReason("");
			setExtraChargesAmount(0);
			setExtraChargesReason("");
			setCustomerDetails({});
			setCustomerModalOpen(true);
			setResumedOrderId(null);
			utils.orders.list.invalidate();
		},
		onError: (err) => {
			toast.error(`Hold bill failed: ${err.message}`);
		},
	});

	const consumedOrderRef = useRef<number | null>(null);

	// Effects
	useEffect(() => {
		if (
			fetchedCompletedOrder &&
			consumedOrderRef.current !== fetchedCompletedOrder.id
		) {
			consumedOrderRef.current = fetchedCompletedOrder.id;
			if (typeof window !== "undefined") {
				window.history.replaceState({}, "", "/sales/pos");
			}
			setLastCompletedOrder({
				id: fetchedCompletedOrder.id,
				createdAt: fetchedCompletedOrder.created_at
					? new Date(fetchedCompletedOrder.created_at).toISOString()
					: new Date().toISOString(),
				items:
					fetchedCompletedOrder.orderItems?.map((item: any) => ({
						id: item.id,
						name: item.product?.name || "Item",
						qty: Number(item.quantity) || 0,
						price: Number(item.price).toFixed(2),
					})) || [],
				total: Number(fetchedCompletedOrder.total_amount),
				subtotal:
					(fetchedCompletedOrder.orderItems || []).reduce(
						(sum: number, it: any) =>
							sum +
							(Number.parseFloat(it.price) || 0) *
								(Number(it.quantity) || 0),
						0,
					) ||
					(Number(fetchedCompletedOrder.total_amount) || 0) +
						Number(fetchedCompletedOrder.discount_amount || 0) -
						Number(fetchedCompletedOrder.other_charges || 0),
				discount: Number(fetchedCompletedOrder.discount_amount || 0),
				discountReason: fetchedCompletedOrder.discount_reason || undefined,
				otherCharges: Number(fetchedCompletedOrder.other_charges || 0),
				otherChargesReason:
					fetchedCompletedOrder.other_charges_reason || undefined,
				cashierName: "Counter 1",
				customerName:
					fetchedCompletedOrder.customer?.name || "Walk-in Customer",
				customerPhone: fetchedCompletedOrder.customer?.phone || "",
				address: fetchedCompletedOrder.customer?.address || "",
				village: (fetchedCompletedOrder.customer as any)?.village || "",
				shopName: "",
				payments:
					fetchedCompletedOrder.finance_status === "pending" ||
					fetchedCompletedOrder.finance_status === "unpaid"
						? []
						: [
								{
									methodId: fetchedCompletedOrder.payment_method_id || 1,
									amount: Number(fetchedCompletedOrder.total_amount).toFixed(2),
								},
							],
				finance_status: fetchedCompletedOrder.finance_status || "pending",
			});
		}
	}, [fetchedCompletedOrder]);

	useEffect(() => {
		if (resumeOrder && resumeOrder.orderItems && cart.length === 0) {
			const restoredCart = resumeOrder.orderItems.map((item: any) => ({
				id: item.product?.id || item.product_id,
				name: item.product?.name || `Item #${item.product_id}`,
				price: String(item.price || 0),
				qty: Number(item.quantity) || 1,
			}));
			setCart(restoredCart);

			// Pre-populate customer details from resumed order so customer modal is not shown again
			if (resumeOrder.customer || resumeOrder.customer_id) {
				setCustomerDetails({
					customerId: resumeOrder.customer_id || (resumeOrder.customer as any)?.id,
					customerName: (resumeOrder.customer as any)?.name || undefined,
					customerPhone: (resumeOrder.customer as any)?.phone || undefined,
					customerAddress: (resumeOrder.customer as any)?.address || undefined,
				});
				setCustomerModalOpen(false);
			}

			if (resumeId) {
				setResumedOrderId(Number(resumeId));
			}

			if (
				resumeOrder.discount_amount &&
				Number(resumeOrder.discount_amount) > 0
			) {
				setDiscountAmount(Number(resumeOrder.discount_amount));
				setDiscountType("fixed");
				setDiscountReason(resumeOrder.discount_reason || "");
			}
			if (resumeOrder.other_charges && Number(resumeOrder.other_charges) > 0) {
				setExtraChargesAmount(Number(resumeOrder.other_charges));
				setExtraChargesReason(resumeOrder.other_charges_reason || "");
			}
			if (typeof window !== "undefined") {
				window.history.replaceState({}, "", window.location.pathname);
			}
		}
	}, [resumeOrder, cart.length, resumeId]);

	useEffect(() => {
		const handleOnline = () => setIsOffline(false);
		const handleOffline = () => setIsOffline(true);
		window.addEventListener("online", handleOnline);
		window.addEventListener("offline", handleOffline);
		setIsOffline(!navigator.onLine);
		return () => {
			window.removeEventListener("online", handleOnline);
			window.removeEventListener("offline", handleOffline);
		};
	}, []);

	// Callbacks
	const addToCart = useCallback(
		(product: any, qty = 1) => {
			const catalogItem = displayCatalog?.find((p) => p.id === product.id);
			const rawStock = catalogItem?.qty_on_hand ?? product.qty_on_hand;
			const maxStock = rawStock !== undefined ? Number(rawStock) : 999999;

			if (maxStock <= 0) {
				toast.error(
					locale === "hi"
						? `${getLocalizedProductName(product.name, locale)} स्टॉक में उपलब्ध नहीं है (Out of Stock)!`
						: `${getLocalizedProductName(product.name, locale)} is out of stock!`,
				);
				return;
			}

			setCart((prev) => {
				const existing = prev.find((item) => item.id === product.id);
				if (existing) {
					if (existing.qty >= maxStock) {
						toast.warning(
							locale === "hi"
								? `उपलब्ध स्टॉक केवल ${maxStock} है! इससे अधिक नहीं जोड़ सकते।`
								: `Only ${maxStock} in stock! Cannot add more.`,
						);
						return prev;
					}
					const requested = existing.qty + qty;
					const newQty = Math.min(maxStock, requested);
					if (requested > maxStock) {
						toast.warning(
							locale === "hi"
								? `मात्रा उपलब्ध स्टॉक (${maxStock}) तक सीमित की गई।`
								: `Quantity capped at available stock (${maxStock}).`,
						);
					}
					const pricing = getItemPriceForQty(
						{ ...existing, slabs: catalogItem?.slabs ?? existing.slabs },
						newQty,
						customBillDate,
					);
					const updatedItem = {
						...existing,
						slabs: catalogItem?.slabs ?? existing.slabs,
						qty: newQty,
						price: pricing.price,
						appliedSlab: pricing.appliedSlab,
						isSlabApplied: pricing.isSlabApplied,
						slabSavings: pricing.slabSavings,
					};
					return [updatedItem, ...prev.filter((item) => item.id !== product.id)];
				}

				const newQty = Math.min(maxStock, qty);
				if (qty > maxStock) {
					toast.warning(
						locale === "hi"
							? `मात्रा उपलब्ध स्टॉक (${maxStock}) तक सीमित की गई।`
							: `Quantity capped at available stock (${maxStock}).`,
					);
				}
				const pricing = getItemPriceForQty(
					{ ...product, slabs: catalogItem?.slabs ?? product.slabs },
					newQty,
					customBillDate,
				);
				return [
					{
						...product,
						slabs: catalogItem?.slabs ?? product.slabs,
						price: pricing.price,
						qty: newQty,
						appliedSlab: pricing.appliedSlab,
						isSlabApplied: pricing.isSlabApplied,
						slabSavings: pricing.slabSavings,
					},
					...prev,
				];
			});
		},
		[displayCatalog, locale, customBillDate],
	);

	const handleAddFromOfferModal = useCallback(
		(item: any) => {
			addToCart(
				{
					id: item.id,
					name: item.name,
					price: item.originalPrice.toString(),
					offerPrice: item.currentPrice.toString(),
					hasDailyOffer: true,
					dailyOfferReason: item.offer?.reason || "Warehouse Offer",
					dailyOfferPercent: item.offer?.discountPercent || 0,
					qty_on_hand: item.stock,
					unit: item.unit,
					barcode: item.barcode,
					sku: item.sku,
				},
				1,
			);
			toast.success(
				locale === "hi"
					? `${getLocalizedProductName(item.name, locale)} ऑफ़र मूल्य ₹${item.currentPrice} पर जोड़ा गया!`
					: `Added ${item.name} at offer price ₹${item.currentPrice}!`,
			);
		},
		[addToCart, locale],
	);

	useEffect(() => {
		let barcode = "";
		let timeout: NodeJS.Timeout;

		const handleKeyDown = (e: KeyboardEvent) => {
			if (
				e.target instanceof HTMLInputElement ||
				e.target instanceof HTMLTextAreaElement
			) {
				return;
			}

			if (e.key === "Enter") {
				if (barcode && catalog) {
					if (barcode.length === 13 && barcode.startsWith("21")) {
						const itemCode = barcode.substring(2, 7);
						const weightStr = barcode.substring(7, 12);
						const qty = Number.parseFloat(weightStr) / 1000;
						const product = catalog.find((p) => p.barcode === itemCode);
						if (product) {
							if (product.is_weighted) {
								addToCart(product, qty);
								toast.success(
									`Added ${getLocalizedProductName(product.name, locale)} (${qty.toFixed(3)}kg)`,
								);
							} else {
								addToCart(product, 1);
								toast.warning("Product is not weighted, added 1 unit");
							}
						} else {
							toast.error("Product not found");
						}
					} else if (barcode.length === 13 && barcode.startsWith("22")) {
						const itemCode = barcode.substring(2, 7);
						const priceStr = barcode.substring(7, 12);
						const price = Number.parseFloat(priceStr) / 100;
						const product = catalog.find((p) => p.barcode === itemCode);
						if (product) {
							if (product.is_weighted) {
								const qty = price / Number.parseFloat(product.price);
								addToCart(product, qty);
								toast.success(
									`Added ${getLocalizedProductName(product.name, locale)} (${qty.toFixed(3)}kg)`,
								);
							} else {
								addToCart(product, 1);
								toast.warning("Product is not weighted, added 1 unit");
							}
						} else {
							toast.error("Product not found");
						}
					} else {
						const product = catalog.find(
							(p) => p.barcode === barcode || p.sku === barcode,
						);
						if (product) {
							addToCart(product, 1);
							toast.success(
								`Added ${getLocalizedProductName(product.name, locale)}`,
							);
						} else {
							toast.error("Product not found");
						}
					}
				}
				barcode = "";
				return;
			}

			if (e.key.length === 1) {
				barcode += e.key;
				clearTimeout(timeout);
				timeout = setTimeout(() => {
					barcode = "";
				}, 100);
			}
		};

		window.addEventListener("keydown", handleKeyDown);
		return () => window.removeEventListener("keydown", handleKeyDown);
	}, [catalog, addToCart, locale]);

	const updateQty = (id: number, delta: number) => {
		const product = displayCatalog?.find((p) => p.id === id);
		const rawStock = product?.qty_on_hand;
		const maxStock = rawStock !== undefined ? Number(rawStock) : 999999;

		setCart((prev) =>
			prev.map((item) => {
				if (item.id === id) {
					if (delta > 0 && item.qty >= maxStock) {
						toast.warning(
							locale === "hi"
								? `उपलब्ध स्टॉक केवल ${maxStock} है! इससे अधिक नहीं जोड़ सकते।`
								: `Stock limit reached! Only ${maxStock} units available.`,
						);
						return item;
					}
					const calculated = item.qty + delta;
					const newQty = Math.max(
						0.001,
						Math.min(
							maxStock,
							Number.parseFloat(calculated.toFixed(3)),
						),
					);
					const pricing = getItemPriceForQty(
						{ ...item, slabs: product?.slabs ?? item.slabs },
						newQty,
						customBillDate,
					);
					return {
						...item,
						slabs: product?.slabs ?? item.slabs,
						qty: newQty,
						price: pricing.price,
						appliedSlab: pricing.appliedSlab,
						isSlabApplied: pricing.isSlabApplied,
						slabSavings: pricing.slabSavings,
					};
				}
				return item;
			}),
		);
	};

	const setDirectQty = (id: number, val: number) => {
		if (isNaN(val) || val <= 0) return;
		const product = displayCatalog?.find((p) => p.id === id);
		const rawStock = product?.qty_on_hand;
		const maxStock = rawStock !== undefined ? Number(rawStock) : 999999;

		if (val > maxStock) {
			toast.warning(
				locale === "hi"
					? `मात्रा उपलब्ध स्टॉक (${maxStock}) से अधिक नहीं हो सकती!`
					: `Quantity cannot exceed available stock (${maxStock})!`,
			);
			val = maxStock;
		}

		setCart((prev) =>
			prev.map((item) => {
				if (item.id === id) {
					const pricing = getItemPriceForQty(
						{ ...item, slabs: product?.slabs ?? item.slabs },
						val,
						customBillDate,
					);
					return {
						...item,
						slabs: product?.slabs ?? item.slabs,
						qty: val,
						price: pricing.price,
						appliedSlab: pricing.appliedSlab,
						isSlabApplied: pricing.isSlabApplied,
						slabSavings: pricing.slabSavings,
					};
				}
				return item;
			}),
		);
	};

	const removeFromCart = (id: number) => {
		setCart((prev) => prev.filter((item) => item.id !== id));
	};

	// Discount Dialog Handlers
	const openDiscountDialog = () => {
		setTempDiscountVal(discountAmount > 0 ? String(discountAmount) : "");
		setTempDiscountType(discountType);
		setTempDiscountReason(discountReason);
		setTempCustomDiscountReason(
			DISCOUNT_PRESET_REASONS.includes(discountReason) ? "" : discountReason,
		);
		setDiscountModalOpen(true);
	};

	const applyDiscount = () => {
		const parsedVal = Number.parseFloat(tempDiscountVal);
		if (isNaN(parsedVal) || parsedVal <= 0) {
			setDiscountAmount(0);
			setDiscountReason("");
			setDiscountModalOpen(false);
			toast.info(locale === "hi" ? "छूट हटा दी गई" : "Discount removed");
			return;
		}

		const finalReason =
			tempDiscountReason === "Custom / Other Reason" || !tempDiscountReason
				? tempCustomDiscountReason.trim() ||
					(locale === "hi" ? "विशेष छूट" : "Special Discount")
				: tempDiscountReason;

		setDiscountAmount(parsedVal);
		setDiscountType(tempDiscountType);
		setDiscountReason(finalReason);
		setDiscountModalOpen(false);
		toast.success(
			locale === "hi" ? "छूट सफलतापूर्वक लागू की गई!" : "Discount applied!",
		);
	};

	const clearDiscount = () => {
		setDiscountAmount(0);
		setDiscountReason("");
		setTempDiscountVal("");
		setTempDiscountReason("");
		setTempCustomDiscountReason("");
		setDiscountModalOpen(false);
		toast.info(locale === "hi" ? "छूट हटा दी गई" : "Discount removed");
	};

	// Extra Charges Dialog Handlers
	const openExtraChargesDialog = () => {
		setTempExtraVal(extraChargesAmount > 0 ? String(extraChargesAmount) : "");
		setTempExtraReason(extraChargesReason);
		setTempCustomExtraReason(
			EXTRA_CHARGES_PRESET_REASONS.includes(extraChargesReason)
				? ""
				: extraChargesReason,
		);
		setExtraChargesModalOpen(true);
	};

	const applyExtraCharges = () => {
		const parsedVal = Number.parseFloat(tempExtraVal);
		if (isNaN(parsedVal) || parsedVal <= 0) {
			setExtraChargesAmount(0);
			setExtraChargesReason("");
			setExtraChargesModalOpen(false);
			toast.info(
				locale === "hi" ? "अतिरिक्त शुल्क हटा दिया गया" : "Extra charges removed",
			);
			return;
		}

		const finalReason =
			tempExtraReason === "Custom / Other Charge" || !tempExtraReason
				? tempCustomExtraReason.trim() ||
					(locale === "hi" ? "अतिरिक्त शुल्क" : "Extra Charge")
				: tempExtraReason;

		setExtraChargesAmount(parsedVal);
		setExtraChargesReason(finalReason);
		setExtraChargesModalOpen(false);
		toast.success(
			locale === "hi" ? "अतिरिक्त शुल्क जोड़ा गया!" : "Extra charges added!",
		);
	};

	const clearExtraCharges = () => {
		setExtraChargesAmount(0);
		setExtraChargesReason("");
		setTempExtraVal("");
		setTempExtraReason("");
		setTempCustomExtraReason("");
		setExtraChargesModalOpen(false);
		toast.info(
			locale === "hi" ? "अतिरिक्त शुल्क हटा दिया गया" : "Extra charges removed",
		);
	};

	const handleCheckout = () => {
		if (cart.length === 0) return toast.error(t.emptyCart);

		// Strict Stock Validation: Ensure no cart item exceeds warehouse/branch inventory
		for (const item of cart) {
			const prod = displayCatalog?.find((p) => p.id === item.id);
			if (prod && prod.qty_on_hand !== undefined) {
				const available = Number(prod.qty_on_hand);
				if (item.qty > available) {
					toast.error(
						locale === "hi"
							? `त्रुटि: ${getLocalizedProductName(item.name, locale)} की मात्रा (${item.qty}) उपलब्ध स्टॉक (${available}) से अधिक है! कृपया मात्रा घटाएं।`
							: `Error: Quantity for ${getLocalizedProductName(item.name, locale)} (${item.qty}) exceeds available stock (${available})! Please reduce quantity.`,
					);
					return;
				}
			}
		}

		setPaymentModalOpen(true);
	};

	const handleRepeatLastOrder = async () => {
		if (!customerDetails?.customerId || isRepeatingOrder) return;
		setIsRepeatingOrder(true);
		try {
			const last = await utils.pos.lastCustomerOrder.fetch({
				customerId: customerDetails.customerId,
			});
			if (!last || !last.items || last.items.length === 0) {
				toast.info(
					locale === "hi"
						? "इस ग्राहक का कोई पिछला ऑर्डर नहीं मिला"
						: "No previous order found for this customer",
				);
				return;
			}
			let addedCount = 0;
			for (const row of last.items) {
				const matched = effectiveCatalog.find((p) => p.id === row.productId);
				if (matched) {
					addToCart(matched, row.quantity);
					addedCount++;
				}
			}
			if (addedCount > 0) {
				toast.success(
					locale === "hi"
						? `पिछले बिल (#${last.orderId}) से ${addedCount} आइटम जोड़े गए`
						: `Loaded ${addedCount} item(s) from last bill (#${last.orderId})`,
				);
			} else {
				toast.warning(
					locale === "hi"
						? "पिछले ऑर्डर के आइटम अभी कैटलॉग में उपलब्ध नहीं हैं"
						: "Previous order items are currently unavailable in catalog",
				);
			}
		} catch (err) {
			console.error("Failed to repeat last order:", err);
			toast.error(
				locale === "hi"
					? "पिछला ऑर्डर लोड करने में समस्या हुई"
					: "Failed to load last order",
			);
		} finally {
			setIsRepeatingOrder(false);
		}
	};

	// Auto-Save Draft Cart & Frequent Combos (100% localStorage, 0 server compute)
	useEffect(() => {
		if (typeof window === "undefined") return;
		try {
			const rawCombos = localStorage.getItem("evaluna_pos_combos");
			if (rawCombos) {
				const parsed = JSON.parse(rawCombos);
				if (Array.isArray(parsed)) setSavedCombos(parsed);
			}
			const rawDraft = localStorage.getItem("evaluna_sales_pos_draft");
			if (rawDraft && cart.length === 0 && !resumeId && !cloneId) {
				const parsedDraft = JSON.parse(rawDraft);
				if (Array.isArray(parsedDraft?.cart) && parsedDraft.cart.length > 0) {
					setDraftRecovery(parsedDraft);
				}
			}
		} catch {
			// ignore malformed storage
		}
	}, []);

	useEffect(() => {
		if (typeof window === "undefined") return;
		try {
			if (cart.length > 0) {
				localStorage.setItem(
					"evaluna_sales_pos_draft",
					JSON.stringify({ cart, customerDetails, savedAt: Date.now() }),
				);
			} else if (!draftRecovery) {
				localStorage.removeItem("evaluna_sales_pos_draft");
			}
		} catch {
			// ignore storage quota errors
		}
	}, [cart, customerDetails, draftRecovery]);

	const handleSaveCurrentCombo = () => {
		const trimmed = comboNameInput.trim();
		if (!trimmed || cart.length === 0) return;
		const nextCombos = [
			...savedCombos.filter((c) => c.name.toLowerCase() !== trimmed.toLowerCase()),
			{
				name: trimmed,
				items: cart.map((c) => ({ id: c.id, qty: Number(c.qty) || 1 })),
			},
		].slice(-10);
		setSavedCombos(nextCombos);
		localStorage.setItem("evaluna_pos_combos", JSON.stringify(nextCombos));
		setComboNameInput("");
		setSavingCombo(false);
		toast.success(
			locale === "hi" ? `कॉम्बो "${trimmed}" सहेजा गया` : `Saved combo "${trimmed}"`,
		);
	};

	const handleApplyCombo = (combo: {
		name: string;
		items: Array<{ id: number; qty: number }>;
	}) => {
		let count = 0;
		for (const ci of combo.items) {
			const prod = effectiveCatalog.find((p) => p.id === ci.id);
			if (prod) {
				addToCart(prod, ci.qty);
				count++;
			}
		}
		if (count > 0) {
			playScanBeep();
			toast.success(`Added ${count} item(s) from "${combo.name}"`);
		}
	};

	// Desktop POS Keyboard Shortcuts: F2 = Focus Search, F4 = Hold Bill, F8 = Pay Now
	const posShortcutRef = useRef({
		handleCheckout: () => {},
		handleHold: () => {},
	});
	posShortcutRef.current = {
		handleCheckout,
		handleHold: () => {
			if (cart.length === 0 || suspendMutation.isPending) return;
			suspendMutation.mutate({
				customerId: customerDetails?.customerId,
				items: cart,
				total: total.toString(),
				discountAmount: discountValue > 0 ? String(discountValue) : undefined,
				discountReason: discountReason || undefined,
				otherCharges:
					extraChargesValue > 0 ? String(extraChargesValue) : undefined,
				otherChargesReason: extraChargesReason || undefined,
			} as any);
		},
	};

	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === "F2") {
				e.preventDefault();
				searchInputRef.current?.focus();
				searchInputRef.current?.select();
			} else if (e.key === "F4") {
				e.preventDefault();
				posShortcutRef.current.handleHold();
			} else if (e.key === "F8") {
				e.preventDefault();
				posShortcutRef.current.handleCheckout();
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, []);

	const finalizeOrder = (
		payments: any[],
		customer?: {
			customerId?: number;
			customerName?: string;
			customerPhone?: string;
			shopName?: string;
			address?: string;
		},
	) => {
		if (checkingOutRef.current || checkoutMutation.isPending) return;

		if (customer) setCustomerDetails(customer);

		if (isOffline) {
			const tempId = `OFF-ORD-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 899 + 100)}`;
			void queueOfflineOrder({
				clientTempId: tempId,
				customerId: customer?.customerId,
				customerName: customer?.customerName || "Walk-in Customer",
				items: cart.map((c) => ({
					productId: c.id,
					productName: c.name,
					quantity: c.qty,
					unitPrice: Number(c.price) || 0,
				})),
				totalAmount: total,
				paymentMethod: payments?.[0]?.methodId === 1 ? "Cash" : "Other",
				createdAt: new Date().toISOString(),
			});

			toast.success(
				locale === "hi"
					? "ऑफ़लाइन बिल सेव हो गया! (नेट आते ही सिंक होगा)"
					: "Offline order saved! Will sync when online.",
			);

			setLastCompletedOrder({
				id: tempId,
				createdAt: new Date().toISOString(),
				items: cart,
				total: total,
				subtotal: subtotal,
				discount: discountValue,
				discountReason: discountReason || undefined,
				otherCharges: extraChargesValue,
				otherChargesReason: extraChargesReason || undefined,
				payments: payments,
				finance_status: payments && payments.length > 0 ? "paid" : "pending",
				customerName: customer?.customerName || "Walk-in Customer",
				customerPhone: customer?.customerPhone || "",
				address: customer?.address || "",
				shopName: customer?.shopName || "",
				offline: true,
			});

			setCart([]);
			setDiscountAmount(0);
			setDiscountReason("");
			setExtraChargesAmount(0);
			setExtraChargesReason("");
			checkingOutRef.current = false;
			return;
		}

		checkingOutRef.current = true;
		if (!checkoutIdempotencyKeyRef.current) {
			checkoutIdempotencyKeyRef.current = crypto.randomUUID();
		}
		setLastPayments(payments);
		checkoutMutation.mutate({
			idempotencyKey: checkoutIdempotencyKeyRef.current,
			existingOrderId: resumedOrderId ?? undefined,
			customerId: customer?.customerId || customerDetails?.customerId,
			items: cart.map((c) => ({
				productId: c.id,
				quantity: c.qty,
				price: String(c.price),
			})),
			payments: payments,
			isOfflineSync: false,
			discountAmount: discountValue > 0 ? String(discountValue) : undefined,
			discountReason: discountReason || undefined,
			otherCharges:
				extraChargesValue > 0 ? String(extraChargesValue) : undefined,
			otherChargesReason: extraChargesReason || undefined,
			customBillDate: customBillDate || undefined,
		} as any);
	};

	const handleAddItemsFromHistory = useCallback(
		(items: any[]) => {
			if (!items || items.length === 0) return;
			let addedCount = 0;
			for (const item of items) {
				const matchedProduct = displayCatalog?.find(
					(p) => p.id === item.productId || p.id === item.id,
				);
				if (matchedProduct) {
					addToCart(matchedProduct, 1);
					addedCount++;
				} else {
					addToCart(
						{
							id: item.productId || item.id,
							name: item.name,
							price: item.price,
						},
						1,
					);
					addedCount++;
				}
			}
			if (addedCount > 0) {
				toast.success(
					locale === "hi"
						? `${addedCount} सामान कार्ट में जोड़े गए!`
						: `${addedCount} item(s) added to cart!`,
				);
			}
		},
		[displayCatalog, addToCart, locale],
	);

	const categories = useMemo(() => {
		if (!displayCatalog) return [];
		const cats = new Set<string>();
		for (const p of displayCatalog) {
			if (p.category && p.category.trim()) {
				cats.add(p.category.trim());
			}
		}
		return Array.from(cats).sort();
	}, [displayCatalog]);

	const filteredCatalog = useMemo(() => {
		if (!searchableCatalog) return [];
		let result = searchableCatalog;
		if (selectedCategory !== "all") {
			result = result.filter((p: any) => p.category === selectedCategory);
		}
		if (debouncedSearch.trim()) {
			const rawQ = debouncedSearch.trim();
			const q = rawQ.toLowerCase();
			const numericQ = rawQ.replace(/[^0-9]/g, "");

			// First priority: Filter products whose name, Hindi name, SKU, Barcode, or ID matches
			const matchesName = result.filter((p: any) => {
				// Fast numeric ID match
				if (
					numericQ &&
					(String(p.id) === numericQ ||
						`#${p.id}` === q ||
						`p-${p.id}` === q)
				) {
					return true;
				}

				if (p._nameKey.includes(q)) return true;

				// Word token matching for multi-word queries against name/sku/barcode
				const searchTokens = q.split(/\s+/).filter(Boolean);
				if (searchTokens.length > 1) {
					return searchTokens.every((token: string) =>
						p._nameKey.includes(token),
					);
				}

				return false;
			});

			// If name-matching products are found, return ONLY those (e.g. typing "Besan" returns Besan Khulla, Besan 500g, NOT Chawal/Maida)
			if (matchesName.length > 0) {
				return matchesName;
			}

			// Fallback: If no product name matches, check if user explicitly searched for an exact category
			result = result.filter((p: any) => p._categoryKey.includes(q));
		}
		return result;
	}, [searchableCatalog, debouncedSearch, selectedCategory]);

	if (lastCompletedOrder) {
		const handleClose = () => {
			setLastCompletedOrder(null);
			// Reset customer details and prompt selection for next sale
			setCustomerDetails({});
			setCustomerModalOpen(true);
			const dest = activeReturnUrl || "/sales/pos";
			setActiveReturnUrl(null);
			if (typeof window !== "undefined") {
				window.history.replaceState({}, "", dest);
			}
			router.replace(dest);
		};

		return (
			<SaleCompletionScreen
				order={lastCompletedOrder}
				returnUrl={activeReturnUrl || undefined}
				onNewSale={handleClose}
				onClose={handleClose}
			/>
		);
	}

	return (
		<PageTransition className="flex h-[calc(100dvh-140px-env(safe-area-inset-bottom,0px))] w-full flex-col overflow-hidden rounded-lg bg-muted/40 sm:h-[calc(100dvh-136px)] md:h-full md:max-h-[calc(100dvh-56px-1.25rem)] md:flex-row">
			{/* Mobile View Mode Switcher */}
			<div className="flex shrink-0 items-center justify-between border-b bg-background p-2 md:hidden">
				<div className="flex w-full rounded-lg bg-muted p-1">
					<button
						type="button"
						onClick={() => setActiveMobileTab("catalog")}
						className={`flex-1 rounded-md py-1.5 font-semibold text-xs transition-all ${
							activeMobileTab === "catalog"
								? "bg-background text-foreground shadow-sm"
								: "text-muted-foreground hover:text-foreground"
						}`}
					>
						{t.posTitle}
					</button>
					<button
						type="button"
						onClick={() => setActiveMobileTab("cart")}
						className={`relative flex-1 rounded-md py-1.5 font-semibold text-xs transition-all ${
							activeMobileTab === "cart"
								? "bg-background text-foreground shadow-sm"
								: "text-muted-foreground hover:text-foreground"
						}`}
					>
						{t.currentOrder} (
						{cart.reduce((acc, item) => acc + (item.qty || 1), 0)})
						{cart.length > 0 && (
							<span className="ml-1.5 inline-block h-2 w-2 rounded-full bg-primary" />
						)}
					</button>
				</div>
			</div>

			{/* Left Pane - Catalog */}
			<div
				className={`min-h-0 flex-1 flex-col overflow-hidden border-r p-2.5 sm:p-4 ${
					activeMobileTab === "catalog" ? "flex" : "hidden md:flex"
				}`}
			>
				<div className="mb-2.5 flex shrink-0 flex-col gap-2 sm:mb-4 sm:flex-row sm:items-center sm:justify-between">
					<div className="flex items-center justify-between gap-2">
						<div className="flex items-center gap-2">
							<h1 className="font-bold text-xl sm:text-2xl">{t.posTitle}</h1>
							{displayCatalog && displayCatalog.length > 0 && (
								<span className="rounded-md border bg-muted px-2 py-0.5 font-semibold text-muted-foreground text-xs">
									{displayCatalog.length} Products
								</span>
							)}
						</div>
						{/* Mobile Online / Offline indicator */}
						<div className="flex items-center sm:hidden">
							{isOffline ? (
								<span className="flex items-center gap-1 font-semibold text-destructive text-xs">
									<WifiOff className="h-3.5 w-3.5" />
									<span className="text-[10px]">{t.offline}</span>
								</span>
							) : (
								<span className="flex items-center gap-1 font-semibold text-emerald-600 text-xs dark:text-emerald-400">
									<Wifi className="h-3.5 w-3.5" />
									<span className="text-[10px]">{t.online}</span>
								</span>
							)}
						</div>
					</div>

					{/* Action controls row: Bill date, Today's Offers, Customer/Route with smooth horizontal scroll */}
					<div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0 touch-pan-x no-scrollbar shrink-0">
						{/* Custom Bill Date Selector */}
						<div className="flex shrink-0 items-center gap-1">
							<div className="relative flex items-center">
								<Label htmlFor="pos-bill-date" className="sr-only">
									Bill Date
								</Label>
								<div
									className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-semibold text-xs transition-all ${
										customBillDate
											? "border-amber-500/60 bg-amber-50 text-amber-900 shadow-xs dark:bg-amber-950/50 dark:text-amber-300"
											: "border-border bg-background text-foreground hover:bg-muted/50"
									}`}
								>
									<Calendar
										className={`h-3.5 w-3.5 ${customBillDate ? "text-amber-600" : "text-muted-foreground"}`}
									/>
									<span className="hidden text-[11px] text-muted-foreground sm:inline">
										{locale === "hi" ? "बिल तारीख:" : "Bill Date:"}
									</span>
									<input
										id="pos-bill-date"
										type="date"
										value={customBillDate}
										onChange={(e) => setCustomBillDate(e.target.value)}
										className="w-[115px] min-w-0 cursor-pointer border-none bg-transparent p-0 font-bold text-foreground text-xs focus:outline-none sm:w-[125px] dark:text-slate-100"
									/>
									{customBillDate && (
										<button
											type="button"
											onClick={() => setCustomBillDate("")}
											className="ml-0.5 rounded-full p-0.5 font-extrabold text-amber-700 text-xs hover:bg-amber-200 hover:text-red-700"
											title={
												locale === "hi"
													? "वास्तविक समय (आज) पर रीसेट करें"
													: "Reset to Real-time (Today)"
											}
										>
											×
										</button>
									)}
								</div>
							</div>
						</div>

						{/* Warehouse Daily Offers Button */}
						<Button
							type="button"
							size="sm"
							onClick={() => setWarehouseOffersOpen(true)}
							className="h-8 shrink-0 gap-1.5 border border-amber-500 bg-amber-500/15 font-bold text-amber-900 text-xs shadow-2xs hover:bg-amber-500/25 dark:border-amber-600 dark:bg-amber-950/60 dark:text-amber-200"
							title={
								locale === "hi"
									? "गोदाम द्वारा जोड़े गए आज के सभी उत्पाद ऑफ़र और छूट देखें"
									: "View all discounted products and today's offers from Warehouse"
							}
						>
							<Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-600 animate-pulse dark:text-amber-400" />
							<span>
								{locale === "hi" ? "आज के ऑफ़र & छूट" : "Today's Offers & Discounts"}
							</span>
							{activeOffersCount > 0 && (
								<span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-600 px-1 text-[10px] font-black text-white">
									{activeOffersCount}
								</span>
							)}
						</Button>

						{/* Customer / Route Action Button */}
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={() => setCustomerModalOpen(true)}
							className="h-8 shrink-0 gap-1.5 border-emerald-500/40 bg-emerald-50/60 font-semibold text-emerald-800 text-xs hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300"
						>
							<User className="h-3.5 w-3.5 text-emerald-600" />
							{customerDetails?.customerName ? (
								<span className="max-w-[140px] truncate font-bold">
									{customerDetails.customerName}
								</span>
							) : (
								<span>
									{locale === "hi" ? "ग्राहक / रूट चुनें" : "Customer / Route"}
								</span>
							)}
						</Button>

						{customerDetails?.customerId && (
							<Button
								type="button"
								variant="outline"
								size="sm"
								onClick={handleRepeatLastOrder}
								disabled={isRepeatingOrder}
								className="h-8 shrink-0 gap-1 border-blue-500/40 bg-blue-50/60 font-semibold text-blue-800 text-xs hover:bg-blue-100 dark:bg-blue-950/40 dark:text-blue-300"
								title={
									locale === "hi"
										? "इस ग्राहक का पिछला बिल 1 क्लिक में दोहराएं"
										: "Repeat this customer's last bill in 1 click"
								}
							>
								{isRepeatingOrder ? (
									<Loader2 className="h-3.5 w-3.5 animate-spin" />
								) : (
									<RotateCcw className="h-3.5 w-3.5" />
								)}
								<span>
									{locale === "hi" ? "पिछला बिल" : "Repeat Last"}
								</span>
							</Button>
						)}

						{/* Desktop Online / Offline status badge */}
						<div className="hidden sm:flex items-center">
							{isOffline ? (
								<span className="flex items-center gap-1.5 font-semibold text-destructive text-xs sm:text-sm">
									<WifiOff className="h-4 w-4" /> {t.offline}
								</span>
							) : (
								<span className="flex items-center gap-1.5 font-semibold text-primary text-xs sm:text-sm">
									<Wifi className="h-4 w-4" /> {t.online}
								</span>
							)}
						</div>
					</div>
				</div>

				{/* Search & Category Pills */}
				<div className="mb-3 flex shrink-0 flex-col gap-2 sm:mb-4">
					{/* Salesman Daily Target Live Progress Bar */}
					{salesSummary && (
						<div className="flex items-center gap-3 rounded-lg border border-emerald-500/25 bg-emerald-50/40 px-3 py-1.5 text-[11px] dark:bg-emerald-950/20">
							<span className="shrink-0 font-bold text-emerald-800 dark:text-emerald-300">
								🎯 {locale === "hi" ? "आज का लक्ष्य:" : "Daily Target:"}
							</span>
							<div className="h-2 flex-1 overflow-hidden rounded-full bg-emerald-200/70 dark:bg-emerald-900/50">
								<div
									className="h-full rounded-full bg-emerald-600 transition-all duration-500"
									style={{
										width: `${Math.min(100, Math.max(0, Number(salesSummary.progress || 0)))}%`,
									}}
								/>
							</div>
							<span className="shrink-0 font-mono font-bold text-emerald-800 dark:text-emerald-300">
								₹{Number(salesSummary.todaySales || 0).toLocaleString("en-IN")} / ₹
								{Number(salesSummary.dailyGoal || 50000).toLocaleString("en-IN")} (
								{salesSummary.progress || 0}%)
							</span>
						</div>
					)}
					<div className="flex items-center gap-2">
						<div className="relative flex-1 min-w-0">
							<Search className="absolute top-2.5 left-3 h-4 w-4 text-muted-foreground sm:top-3" />
							<Input
								ref={searchInputRef}
								type="text"
								suppressHydrationWarning
								placeholder={`${t.searchPlaceholder} (F2)`}
								value={search}
								onChange={(e) => setSearch(e.target.value)}
								className="h-9 bg-background pl-9 text-xs sm:h-10 sm:text-sm"
							/>
						</div>
						<VoiceSearchButton
							locale={locale}
							onTranscript={(text) => {
								setSearch(text);
								playScanBeep();
							}}
						/>
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={() => setScannerOpen(true)}
							className="h-9 sm:h-10 shrink-0 gap-1.5 px-2.5 sm:px-3"
							title={locale === "hi" ? "कैमरा से बारकोड स्कैन करें" : "Scan Barcode with Camera"}
						>
							<Camera className="h-4 w-4 text-primary" />
							<span className="hidden sm:inline text-xs font-medium">
								{locale === "hi" ? "स्कैन" : "Scan"}
							</span>
						</Button>
					</div>
					<CameraBarcodeScannerModal
						open={scannerOpen}
						onOpenChange={setScannerOpen}
						onScan={(barcode) => {
							const matched = effectiveCatalog.find(
								(p) =>
									p.barcode === barcode ||
									p.sku === barcode ||
									String(p.id) === barcode,
							);
							if (matched) {
								addToCart(matched, 1);
								playScanBeep();
								toast.success(
									locale === "hi"
										? `${getLocalizedProductName(matched.name, locale)} कार्ट में जोड़ा गया`
										: `Added ${matched.name} to cart`,
								);
							} else {
								setSearch(barcode);
								toast.info(
									locale === "hi"
										? `बारकोड खोजा जा रहा है: ${barcode}`
										: `Searching barcode: ${barcode}`,
								);
							}
						}}
						title={locale === "hi" ? "प्रोडक्ट बारकोड स्कैन करें" : "Scan Product Barcode"}
						description={
							locale === "hi"
								? "कार्ट में तुरंत जोड़ने के लिए प्रोडक्ट के बारकोड पर कैमरा दिखाएं।"
								: "Point your camera at a product barcode to add it directly to cart."
						}
					/>

					{/* Category Quick Filter Chips */}
					{categories.length > 0 && (
						<div className="scrollbar-thin flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
							<button
								type="button"
								onClick={() => setSelectedCategory("all")}
								className={`shrink-0 rounded-full px-2.5 py-1 font-medium transition-all ${
									selectedCategory === "all"
										? "bg-primary font-bold text-primary-foreground shadow-xs"
										: "bg-muted text-muted-foreground hover:bg-muted/80"
								}`}
							>
								All ({catalog?.length || 0})
							</button>
							{categories.map((c) => {
								const count =
									catalog?.filter((p) => p.category === c).length || 0;
								return (
									<button
										key={c}
										type="button"
										onClick={() => setSelectedCategory(c)}
										className={`shrink-0 rounded-full px-2.5 py-1 font-medium transition-all ${
											selectedCategory === c
												? "bg-primary font-bold text-primary-foreground shadow-xs"
												: "bg-muted text-muted-foreground hover:bg-muted/80"
										}`}
									>
										{c} ({count})
									</button>
								);
							})}
						</div>
					)}

					{/* Top Fast-Moving Quick-Add Strip (1-Tap Add, 0 API calls) */}
					{effectiveCatalog.length > 0 && !debouncedSearch && (
						<div className="scrollbar-thin flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[11px]">
							<span className="shrink-0 font-bold text-amber-600 dark:text-amber-400">
								⚡ {locale === "hi" ? "त्वरित:" : "Quick:"}
							</span>
							{effectiveCatalog
								.filter((p) => Number(p.qty_on_hand ?? 1) > 0)
								.slice(0, 8)
								.map((p) => (
									<button
										key={`quick-${p.id}`}
										type="button"
										onClick={() => {
											addToCart(p, 1);
											toast.success(
												locale === "hi"
													? `+1 ${getLocalizedProductName(p.name, locale)}`
													: `+1 ${p.name}`,
											);
										}}
										className="shrink-0 inline-flex items-center gap-1 rounded-md border border-amber-300/60 bg-amber-50/60 px-2 py-1 font-medium text-amber-950 hover:bg-amber-100 active:scale-95 transition-all dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200"
									>
										<Plus className="h-3 w-3 text-amber-600" />
										<span className="max-w-[110px] truncate">
											{getLocalizedProductName(p.name, locale)}
										</span>
										<span className="font-mono text-[10px] opacity-75">
											₹{Number(p.offerPrice || p.price || 0).toFixed(0)}
										</span>
									</button>
								))}
						</div>
					)}
				</div>

				<ScrollArea className="min-h-0 flex-1">
					{isLoading ? (
						<div className="grid grid-cols-2 gap-3 p-1 sm:gap-4 sm:p-2 md:grid-cols-3 lg:grid-cols-4">
							{[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
								<div
									key={n}
									className="h-28 animate-pulse rounded-xl bg-muted sm:h-32"
								/>
							))}
						</div>
					) : filteredCatalog.length === 0 ? (
						<div className="flex h-64 flex-col items-center justify-center text-center text-muted-foreground">
							<Search className="mb-2 h-10 w-10 text-muted-foreground/30" />
							<p className="font-semibold text-sm">No products found</p>
							<p className="mt-1 text-xs">
								Try clearing your search query or switching to "All" categories.
							</p>
						</div>
					) : (
						<StaggerList className="grid grid-cols-2 gap-3 p-1 pb-20 sm:gap-4 sm:p-2 md:grid-cols-3 md:pb-2 lg:grid-cols-4">
							{filteredCatalog.map((product: any) => {
								const cartItem = cart.find((item) => item.id === product.id);
								const isInCart = Boolean(cartItem);
								const cartQty = cartItem ? cartItem.qty : 0;
								const offerCountdown = getOfferCountdown(
									product.slabEndDate || product.offerEndDate,
									locale,
								);

								return (
									<StaggerItem key={product.id}>
										<AnimatedCard>
											<Card
												className={`group relative flex h-full cursor-pointer flex-col justify-between transition-all duration-200 ${
													product.isOutOfStock || Number(product.qty_on_hand ?? 0) <= 0
														? "opacity-60 cursor-not-allowed border-rose-200/50 bg-gray-50/50 dark:bg-gray-900/50"
														: isInCart
															? "border-emerald-500 bg-emerald-50/40 shadow-sm ring-2 ring-emerald-500/30 dark:border-emerald-500 dark:bg-emerald-950/20"
															: "border-transparent shadow-xs hover:border-primary/40 hover:shadow-sm"
												}`}
												onClick={() => {
													if (product.isOutOfStock || Number(product.qty_on_hand ?? 0) <= 0) {
														toast.error(
															locale === "hi"
																? `${getLocalizedProductName(product.name, locale)} का स्टॉक समाप्त हो चुका है!`
																: `${getLocalizedProductName(product.name, locale)} is out of stock!`,
														);
														return;
													}
													addToCart(product);
												}}
											>
												<CardHeader className="p-3 pb-1 sm:p-4 sm:pb-2">
													<div className="flex items-center justify-between gap-1">
														<CardTitle
															className="flex-1 truncate font-semibold text-gray-900 text-xs sm:text-sm dark:text-gray-100"
															title={getLocalizedProductName(
																product.name,
																locale,
															)}
														>
															{getLocalizedProductName(product.name, locale)}
														</CardTitle>
														<div className="flex shrink-0 items-center gap-1">
															<span
																className={`shrink-0 rounded px-1.5 py-0.5 font-bold font-mono text-[10px] transition-colors ${
																	isInCart
																		? "bg-emerald-600 text-white"
																		: "bg-primary/10 text-primary dark:bg-primary/20"
																}`}
															>
																#{product.id}
															</span>
															{offerCountdown && (
																<span
																	className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-extrabold text-[9px] shadow-2xs ${
																		offerCountdown.urgency === "urgent"
																			? "bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-300/80 dark:border-rose-800 animate-pulse"
																			: "bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-300/80"
																	}`}
																	title={`Offer valid until ${offerCountdown.formattedDate}`}
																>
																	<Clock className="h-2.5 w-2.5" />
																	<span>{offerCountdown.badgeText}</span>
																</span>
															)}
															{isInCart && (
																<button
																	type="button"
																	title={
																		locale === "hi"
																			? "हटाएं (Deselect / Remove)"
																			: "Deselect / Remove from cart"
																	}
																	onClick={(e) => {
																		e.stopPropagation();
																		removeFromCart(product.id);
																	}}
																	className="flex h-5 w-5 items-center justify-center rounded-full bg-rose-100 text-rose-600 shadow-2xs transition-colors hover:bg-rose-500 hover:text-white dark:bg-rose-950 dark:text-rose-300 dark:hover:bg-rose-600"
																>
																	<X className="h-3 w-3" />
																</button>
															)}
														</div>
													</div>
												</CardHeader>
												<CardContent className="flex flex-col justify-end p-3 pt-0 sm:p-4 sm:pt-0">
													{/* Price & Slab Pricing Display */}
													{(() => {
														const activeSlab = findMatchingSlab(
															product.slabs,
															cartQty,
															customBillDate,
														);

														if (activeSlab) {
															return (
																<div className="flex items-baseline gap-1.5">
																	<span className="font-extrabold text-base text-purple-700 sm:text-lg dark:text-purple-300">
																		₹{Number(activeSlab.unitPrice).toFixed(2)}
																	</span>
																	<span className="text-muted-foreground text-xs line-through">
																		₹{Number.parseFloat(product.originalPrice || product.price).toFixed(2)}
																	</span>
																</div>
															);
														}

														if (product.hasDailyOffer) {
															return (
																<div className="space-y-0.5">
																	<div className="flex items-center gap-1.5">
																		<span className="font-semibold text-muted-foreground text-xs line-through sm:text-sm">
																			₹
																			{Number.parseFloat(
																				product.originalPrice || product.price,
																			).toFixed(2)}
																		</span>
																		<span className="font-extrabold text-base text-rose-600 sm:text-lg dark:text-rose-400">
																			₹
																			{Number.parseFloat(
																				product.offerPrice,
																			).toFixed(2)}
																		</span>
																	</div>
																	<div className="flex items-center gap-1 flex-wrap">
																		<span className="inline-flex items-center gap-0.5 rounded bg-rose-500/15 px-1.5 py-0.5 font-bold text-[10px] text-rose-600 dark:text-rose-400">
																			<Tag className="h-2.5 w-2.5" />
																			{product.dailyOfferPercent}% OFF
																		</span>
																		{offerCountdown && (
																			<span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 font-bold text-[9px] text-amber-800 dark:text-amber-200 border border-amber-300/80">
																				<Clock className="h-2.5 w-2.5 shrink-0 animate-pulse text-amber-600" />
																				<span>{locale === "hi" ? `${offerCountdown.formattedDate} तक (${offerCountdown.daysLeft} दिन शेष)` : `till ${offerCountdown.formattedDate} (${offerCountdown.daysLeft}d left)`}</span>
																			</span>
																		)}
																		{product.dailyOfferReason && (
																			<span
																				className="truncate text-[10px] text-muted-foreground"
																				title={product.dailyOfferReason}
																			>
																				•{" "}
																				{product.dailyOfferReason
																					.split("(")[0]
																					.trim()}
																			</span>
																		)}
																	</div>
																</div>
															);
														}

														return (
															<div className="font-bold text-base text-primary sm:text-lg">
																₹{Number.parseFloat(product.price).toFixed(2)}
															</div>
														);
													})()}

													{/* Quantity Slabs Visible Directly From Outside — Compact & Clean (No headers, No wrap) */}
													{product.slabs && product.slabs.length > 0 && (
														<div className="mt-1 rounded-md border border-purple-200/80 bg-purple-50/40 p-1 dark:border-purple-800/70 dark:bg-purple-950/25">
															{/* Offer validity date for salesperson on call */}
															{offerCountdown ? (
																<div className="mb-1 flex items-center justify-between gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[8.5px] font-bold text-amber-900 dark:text-amber-200 border border-amber-300/80 dark:border-amber-800/80 leading-tight">
																	<div className="flex items-center gap-1 min-w-0 shrink-0">
																		<Clock className="h-2.5 w-2.5 shrink-0 animate-pulse text-amber-600 dark:text-amber-400" />
																		<span className="whitespace-nowrap font-mono text-[8.5px] font-bold">
																			{offerCountdown.formattedDate}
																		</span>
																	</div>
																	<span className="shrink-0 whitespace-nowrap font-mono text-[8px] font-extrabold bg-amber-200/80 dark:bg-amber-950/80 text-amber-950 dark:text-amber-100 px-1 py-0.2 rounded">
																		{locale === "hi" ? `${offerCountdown.daysLeft} दिन शेष` : `${offerCountdown.daysLeft}d left`}
																	</span>
																</div>
															) : (
																<div className="mb-0.5 flex items-center justify-between rounded bg-white/70 dark:bg-slate-900/60 px-1 py-0.5 text-[8.5px] font-medium text-muted-foreground border border-purple-100 dark:border-purple-900/40">
																	<span className="flex items-center gap-0.5 whitespace-nowrap">
																		<Calendar className="h-2.5 w-2.5 shrink-0 text-purple-500" />
																		<span>{locale === "hi" ? "दर वैधता:" : "Rate Validity:"}</span>
																	</span>
																	<span className="font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
																		{locale === "hi" ? "नियमित (स्थाई)" : "Standard (Regular)"}
																	</span>
																</div>
															)}
															<div className="space-y-0.5">
																{product.slabs.map((slab: any, idx: number) => {
																	const isCurrentActive = isQuantityInSlab(
																		slab,
																		product.slabs,
																		cartQty,
																		customBillDate,
																	);
																	const slabPrice = Number(slab.unitPrice);
																	const regPrice = Number.parseFloat(product.originalPrice || product.price || "0");
																	const discountPct =
																		regPrice > slabPrice
																			? Math.round(((regPrice - slabPrice) / regPrice) * 100)
																			: 0;

																	return (
																		<div
																			key={idx}
																			className={`flex items-center justify-between rounded px-1.5 py-0.5 transition-all text-[11px] ${
																				isCurrentActive
																					? "bg-purple-600 text-white font-bold shadow-xs ring-1 ring-purple-400"
																					: "bg-white/95 dark:bg-slate-900/90 text-slate-800 dark:text-slate-100 border border-purple-200/50 dark:border-purple-800/50"
																			}`}
																		>
																			<span
																				className={`text-[10px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 ${
																					isCurrentActive ? "text-purple-100" : "text-muted-foreground"
																				}`}
																			>
																				{isCurrentActive && <span className="text-[10px] font-black">✓</span>}
																				<span className="whitespace-nowrap">
																					{slab.minQuantity}
																					{slab.maxQuantity ? `–${slab.maxQuantity}` : "+"} {product.unit && product.unit.toLowerCase() !== "pcs" ? product.unit : "qty"}
																				</span>
																			</span>
																			<div className="flex items-center gap-1 shrink-0 whitespace-nowrap">
																				<span
																					className={`font-mono font-bold whitespace-nowrap ${
																						isCurrentActive ? "text-white" : "text-emerald-600 dark:text-emerald-400"
																					}`}
																				>
																					₹{slabPrice.toFixed(2)}
																				</span>
																				{discountPct > 0 && (
																					<span
																						className={`text-[8px] font-bold whitespace-nowrap ${
																							isCurrentActive ? "text-purple-200" : "text-purple-600 dark:text-purple-400"
																						}`}
																					>
																						({discountPct}%↓)
																					</span>
																				)}
																			</div>
																		</div>
																	);
																})}
															</div>
														</div>
													)}

													{/* Stock Status & Low Stock Alert */}
													<div className="mt-1 flex items-center justify-between gap-1 text-[10px]">
														{product.isOutOfStock ? (
															<span className="font-extrabold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 px-1.5 py-0.5 rounded text-[10px] flex items-center gap-1">
																<AlertCircle className="h-2.5 w-2.5 text-rose-600 dark:text-rose-400 shrink-0" />
																<span>{locale === "hi" ? "स्टॉक समाप्त (0)" : "Out of Stock (0)"}</span>
															</span>
														) : product.isLowStock ? (
															<span className="font-bold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 px-1.5 py-0.5 rounded text-[10px] flex items-center gap-1">
																<AlertTriangle className="h-2.5 w-2.5 text-amber-600 dark:text-amber-400 shrink-0" />
																<span>
																	{locale === "hi"
																		? `कम स्टॉक: ${product.qty_on_hand}${product.unit && product.unit.toLowerCase() !== "pcs" ? ` ${product.unit}` : ""}`
																		: `Low Stock: ${product.qty_on_hand}${product.unit && product.unit.toLowerCase() !== "pcs" ? ` ${product.unit}` : ""}`}
																</span>
															</span>
														) : (
															<span className="text-muted-foreground font-mono text-[10px]">
																{product.qty_on_hand !== undefined
																	? `${product.qty_on_hand}${product.unit && product.unit.toLowerCase() !== "pcs" ? ` ${product.unit}` : ""} in stock`
																	: ""}
															</span>
														)}
														{product.reorder_level &&
															(product.isLowStock || product.isOutOfStock) && (
																<span className="text-muted-foreground font-mono text-[9px]">
																	(Min: {product.reorder_level})
																</span>
															)}
													</div>

													<div className="mt-1 flex min-h-[18px] items-center justify-between gap-1">
														<span
															className="line-clamp-1 flex-1 text-[11px] text-muted-foreground sm:text-xs"
															title={product.description || product.name || ""}
														>
															{getLocalizedProductName(
																product.description || "",
																locale,
															)}
														</span>
														<button
															type="button"
															title={
																locale === "hi"
																	? "पूरा विवरण देखें (Full details)"
																	: "View full product description"
															}
															onClick={(e) => {
																e.stopPropagation();
																setDetailsProduct(product);
															}}
															className="flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground/70 transition-all hover:bg-primary/15 hover:text-primary active:scale-90"
														>
															<Info className="h-3 w-3" />
														</button>
													</div>

													{/* In-box Quantity Controller with Mouse Wheel Scroll & Deselect */}
													{isInCart ? (
														<div
															className="mt-2.5 flex items-center justify-between gap-1 rounded-lg border border-emerald-300 bg-white/95 p-1 shadow-xs dark:border-emerald-700/60 dark:bg-gray-800/95"
															onClick={(e) => e.stopPropagation()}
														>
															<button
																type="button"
																className="flex h-6 w-6 items-center justify-center rounded-md bg-gray-100 text-gray-700 transition-all hover:bg-rose-100 hover:text-rose-600 active:scale-95 dark:bg-gray-700 dark:text-gray-200"
																onClick={(e) => {
																	e.stopPropagation();
																	const nextQty = Math.ceil(cartQty) - 1;
																	if (nextQty <= 0) {
																		removeFromCart(product.id);
																	} else {
																		setDirectQty(product.id, nextQty);
																	}
																}}
																title={
																	locale === "hi"
																		? "कम करें (1 कम करें)"
																		: "Decrease by 1"
																}
															>
																<Minus className="h-3 w-3" />
															</button>

															<ScrollableQtyInput
																qty={cartQty}
																unit={product.unit}
																onChange={(val) => {
																	if (val <= 0) {
																		removeFromCart(product.id);
																	} else {
																		setDirectQty(product.id, val);
																	}
																}}
																onIncrement={() => {
																	const maxStock = Number(product.qty_on_hand !== undefined ? product.qty_on_hand : 999999);
																	if (cartQty >= maxStock) {
																		toast.warning(
																			locale === "hi"
																				? `केवल ${maxStock} पीस उपलब्ध हैं!`
																				: `Only ${maxStock} units available in stock!`,
																		);
																		return;
																	}
																	const nextQty = Math.min(maxStock, Math.floor(cartQty) + 1);
																	setDirectQty(product.id, nextQty);
																}}
																onDecrement={() => {
																	// Pure integer scroll: 5, 4, 3, 2, 1...
																	const nextQty = Math.ceil(cartQty) - 1;
																	if (nextQty <= 0) {
																		removeFromCart(product.id);
																	} else {
																		setDirectQty(product.id, nextQty);
																	}
																}}
																className="flex flex-1 cursor-ns-resize select-none items-center justify-center gap-0.5 rounded bg-emerald-600/10 px-1 py-0.5 text-center font-bold font-mono text-emerald-800 text-xs transition-all hover:bg-emerald-600/20 dark:text-emerald-200"
															/>

															<button
																type="button"
																disabled={cartQty >= Number(product.qty_on_hand !== undefined ? product.qty_on_hand : 999999)}
																className="flex h-6 w-6 items-center justify-center rounded-md bg-gray-100 text-gray-700 transition-all hover:bg-emerald-100 hover:text-emerald-600 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed dark:bg-gray-700 dark:text-gray-200"
																onClick={(e) => {
																	e.stopPropagation();
																	const maxStock = Number(product.qty_on_hand !== undefined ? product.qty_on_hand : 999999);
																	if (cartQty >= maxStock) {
																		toast.warning(
																			locale === "hi"
																				? `केवल ${maxStock} पीस उपलब्ध हैं!`
																				: `Only ${maxStock} units available!`,
																		);
																		return;
																	}
																	const nextQty = Math.min(maxStock, Math.floor(cartQty) + 1);
																	setDirectQty(product.id, nextQty);
																}}
																title={
																	cartQty >= Number(product.qty_on_hand !== undefined ? product.qty_on_hand : 999999)
																		? (locale === "hi" ? "स्टॉक सीमा समाप्त" : "Stock limit reached")
																		: (locale === "hi" ? "बढ़ाएं (1 बढ़ाएं)" : "Increase by 1")
																}
															>
																<Plus className="h-3 w-3" />
															</button>
														</div>
													) : (
														<div className="mt-2.5 flex items-center justify-end">
															{product.isOutOfStock || Number(product.qty_on_hand ?? 0) <= 0 ? (
																<span className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50/70 px-2 py-0.5 font-bold text-[10px] text-rose-600 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-400">
																	{locale === "hi" ? "स्टॉक समाप्त" : "Out of Stock"}
																</span>
															) : (
																<span className="inline-flex items-center gap-1 rounded-md border border-gray-300 border-dashed bg-gray-50/50 px-2 py-0.5 font-semibold text-[11px] text-gray-500 transition-colors group-hover:border-primary group-hover:text-primary dark:border-gray-700 dark:bg-gray-800/40">
																	<Plus className="h-2.5 w-2.5" />
																	{locale === "hi" ? "जोड़ें" : "Add"}
																</span>
															)}
														</div>
													)}
												</CardContent>
											</Card>
										</AnimatedCard>
									</StaggerItem>
								);
							})}
						</StaggerList>
					)}
				</ScrollArea>

				{/* Permanent Mobile Action Bar (Catalog View) — Portaled to document.body so it stays pinned above Mobile Bottom Nav */}
				{activeMobileTab === "catalog" &&
					typeof document !== "undefined" &&
					createPortal(
						<div
							className={`fixed bottom-[calc(4.1rem+env(safe-area-inset-bottom,0px))] left-0 right-0 z-30 border-t p-2.5 shadow-lg backdrop-blur-md md:hidden transition-all ${
								cart.length > 0
									? "border-primary/40 bg-background/98 ring-1 ring-primary/10 dark:bg-slate-900/98"
									: "border-border/60 bg-background/95"
							}`}
						>
						<div className="flex items-center justify-between gap-2">
							{/* Cart total & item count preview with link to Cart tab */}
							<button
								type="button"
								onClick={() => setActiveMobileTab("cart")}
								className="group flex min-w-0 flex-1 cursor-pointer flex-col pl-1 text-left"
								title="View Cart"
							>
								<div className="flex items-center gap-1.5">
									<span className="font-extrabold text-base text-foreground">
										₹{total.toFixed(2)}
									</span>
									{cart.length > 0 && (
										<span className="rounded-full bg-blue-100 px-2 py-0.5 font-bold text-[10px] text-blue-700 dark:bg-blue-900/60 dark:text-blue-300">
											{totalCartQuantity} {locale === "hi" ? "पीस" : "pcs"}
										</span>
									)}
								</div>
								<span className="truncate text-[11px] text-muted-foreground transition-colors group-hover:text-primary">
									{cart.length === 0
										? locale === "hi"
											? "कार्ट खाली है"
											: "Cart is empty"
										: `${cart.length} ${cart.length === 1 ? (locale === "hi" ? "आइटम" : "item") : locale === "hi" ? "आइटम्स" : "items"} • ${locale === "hi" ? "ऑर्डर देखें" : "View Order"} →`}
								</span>
							</button>

							{/* Action Buttons: Hold Bill & Pay Now */}
							<div className="flex shrink-0 items-center gap-1.5">
								<Button
									variant="outline"
									size="sm"
									className="h-9 border-amber-300 bg-amber-50/60 px-2.5 font-semibold text-amber-900 text-xs hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
									onClick={() => {
										suspendMutation.mutate({
											customerId: customerDetails?.customerId,
											items: cart,
											total: total.toString(),
											discountAmount:
												discountValue > 0 ? String(discountValue) : undefined,
											discountReason: discountReason || undefined,
											otherCharges:
												extraChargesValue > 0
													? String(extraChargesValue)
													: undefined,
											otherChargesReason: extraChargesReason || undefined,
										} as any);
									}}
									disabled={cart.length === 0 || suspendMutation.isPending}
								>
									<PauseCircle className="mr-1 h-3.5 w-3.5 text-amber-600" />
									{suspendMutation.isPending ? t.holding : t.holdBill}
								</Button>

								<Button
									size="sm"
									className={`h-9 px-3.5 font-bold text-xs shadow-xs transition-all ${
										cart.length > 0
											? "bg-primary text-primary-foreground hover:bg-primary/90 shadow-sm"
											: "bg-muted text-muted-foreground cursor-not-allowed opacity-60"
									}`}
									onClick={handleCheckout}
									disabled={cart.length === 0 || checkoutMutation.isPending}
								>
									<IndianRupee className="mr-1 h-3.5 w-3.5" />
									{checkoutMutation.isPending ? t.processing : t.payNow}
								</Button>
							</div>
						</div>
					</div>,
					document.body,
				)}
			</div>

			{/* Right Pane - Cart */}
			<div
				className={`z-10 min-h-0 w-full flex-1 flex-col overflow-hidden bg-background p-2.5 shadow-xl sm:p-3.5 md:h-full md:max-h-full md:w-[350px] md:flex-initial lg:w-[400px] ${
					activeMobileTab === "cart" ? "flex" : "hidden md:flex"
				}`}
			>
				<div className="mb-2 flex shrink-0 items-center justify-between sm:mb-3">
					<div className="flex items-center gap-2">
						<h2 className="flex items-center gap-2 font-bold text-foreground text-lg sm:text-xl">
							<ShoppingCart className="h-5 w-5 text-primary" /> {t.currentOrder}
						</h2>
						{cart.length > 0 ? (
							<div className="fade-in zoom-in-95 flex animate-in items-center gap-1.5 duration-200">
								<span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-blue-600 to-indigo-600 px-2.5 py-0.5 font-bold text-white text-xs shadow-xs">
									<Sparkles className="h-3 w-3 animate-pulse text-amber-300" />
									<span>
										{cart.length}{" "}
										{cart.length === 1
											? locale === "hi"
												? "उत्पाद"
												: "Product"
											: locale === "hi"
												? "उत्पाद"
												: "Products"}
									</span>
								</span>
								<span className="inline-flex items-center rounded-full border border-blue-500/30 bg-blue-50/80 px-2 py-0.5 font-bold text-[11px] text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">
									{totalCartQuantity} {locale === "hi" ? "कुल पीस" : "Qty"}
								</span>
							</div>
						) : (
							<span className="rounded-full bg-muted px-2.5 py-0.5 font-medium text-muted-foreground text-xs">
								0 {locale === "hi" ? "उत्पाद" : "Items"}
							</span>
						)}
					</div>
					<div className="flex items-center gap-1">
						{cart.length > 0 && (
							<Button
								type="button"
								variant="outline"
								size="sm"
								onClick={() => setSavingCombo((v) => !v)}
								className="h-7 px-2 text-[11px] border-purple-400/50 text-purple-700 hover:bg-purple-50 dark:text-purple-300 dark:hover:bg-purple-950/40"
								title="Save current cart as a 1-tap combo pack"
							>
								<Layers className="mr-1 h-3 w-3" />
								{locale === "hi" ? "कॉम्बो" : "Combo"}
							</Button>
						)}
						<Button
							variant="ghost"
							size="sm"
							onClick={() => {
								setCart([]);
								setDraftRecovery(null);
								if (typeof window !== "undefined") {
									localStorage.removeItem("evaluna_sales_pos_draft");
								}
							}}
							disabled={cart.length === 0 || checkoutMutation.isPending}
							className="text-muted-foreground text-xs hover:bg-destructive/10 hover:text-destructive"
						>
							{t.clear}
						</Button>
					</div>
				</div>

				{/* Save Combo Inline Bar */}
				{savingCombo && cart.length > 0 && (
					<div className="mb-2 flex items-center gap-1.5 rounded-lg border border-purple-300 bg-purple-50/60 p-2 dark:border-purple-800 dark:bg-purple-950/30">
						<Input
							value={comboNameInput}
							onChange={(e) => setComboNameInput(e.target.value)}
							placeholder={locale === "hi" ? "कॉम्बो का नाम (जैसे Kirana Pack)" : "Combo name (e.g. Kirana Pack)"}
							className="h-8 flex-1 text-xs bg-background"
							onKeyDown={(e) => {
								if (e.key === "Enter") handleSaveCurrentCombo();
							}}
						/>
						<Button type="button" size="sm" className="h-8 text-xs" onClick={handleSaveCurrentCombo}>
							Save
						</Button>
					</div>
				)}

				{/* Saved Frequent Combos 1-Tap Chips */}
				{savedCombos.length > 0 && (
					<div className="mb-2 flex items-center gap-1.5 overflow-x-auto pb-1 text-[11px] shrink-0">
						<span className="shrink-0 font-bold text-purple-700 dark:text-purple-300">
							📦 {locale === "hi" ? "कॉम्बो:" : "Combos:"}
						</span>
						{savedCombos.map((combo) => (
							<button
								key={combo.name}
								type="button"
								onClick={() => handleApplyCombo(combo)}
								className="shrink-0 inline-flex items-center gap-1 rounded-md border border-purple-300/70 bg-purple-50/70 px-2 py-1 font-medium text-purple-900 hover:bg-purple-100 dark:border-purple-800 dark:bg-purple-950/40 dark:text-purple-200"
							>
								<span>{combo.name}</span>
								<span className="font-mono text-[10px] opacity-75">({combo.items.length})</span>
							</button>
						))}
					</div>
				)}

				{/* Unsaved Draft Cart Recovery Banner */}
				{draftRecovery && cart.length === 0 && (
					<div className="mb-2 flex shrink-0 items-center justify-between gap-2 rounded-lg border border-blue-400/60 bg-blue-50/80 px-2.5 py-2 text-xs dark:border-blue-800 dark:bg-blue-950/40">
						<span className="font-semibold text-blue-900 dark:text-blue-200">
							{locale === "hi"
								? `पिछला अधूरा बिल (${draftRecovery.cart.length} आइटम)`
								: `Unsaved Draft Cart (${draftRecovery.cart.length} items)`}
						</span>
						<div className="flex items-center gap-1.5 shrink-0">
							<Button
								type="button"
								size="sm"
								className="h-7 px-2.5 text-[11px]"
								onClick={() => {
									setCart(draftRecovery.cart);
									if (draftRecovery.customerDetails) {
										setCustomerDetails(draftRecovery.customerDetails);
										setCustomerModalOpen(false);
									}
									setDraftRecovery(null);
									toast.success("Draft cart restored!");
								}}
							>
								Restore
							</Button>
							<Button
								type="button"
								variant="ghost"
								size="sm"
								className="h-7 px-2 text-[11px] text-muted-foreground"
								onClick={() => {
									setDraftRecovery(null);
									if (typeof window !== "undefined") {
										localStorage.removeItem("evaluna_sales_pos_draft");
									}
								}}
							>
								Discard
							</Button>
						</div>
					</div>
				)}

				{/* Customer Smart Credit / Bakaya Warning Banner */}
				{customerDetails?.customerId &&
					selectedCustomerRecord &&
					Number(selectedCustomerRecord.store_credit || 0) !== 0 && (() => {
						const creditVal = Number(selectedCustomerRecord.store_credit || 0);
						const isDue = creditVal < 0;
						const absVal = Math.abs(creditVal);
						const isHighRisk = isDue && absVal >= 5000;
						return (
							<div
								className={`mb-2 flex shrink-0 items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
									isHighRisk
										? "border-red-400 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200"
										: isDue
											? "border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
											: "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
								}`}
							>
								<AlertTriangle
									className={`h-4 w-4 shrink-0 ${
										isHighRisk
											? "text-red-600"
											: isDue
												? "text-amber-600"
												: "text-emerald-600"
									}`}
								/>
								<span className="font-semibold">
									{isDue
										? locale === "hi"
											? `पिछला बकाया: ₹${absVal.toFixed(2)}${isHighRisk ? " (क्रेडिट सीमा से अधिक!)" : ""}`
											: `Pending Due (Bakaya): ₹${absVal.toFixed(2)}${isHighRisk ? " — High Credit Alert!" : ""}`
										: locale === "hi"
											? `ग्राहक जमा (Store Credit): ₹${absVal.toFixed(2)}`
											: `Available Store Credit: ₹${absVal.toFixed(2)}`}
								</span>
							</div>
						);
					})()}

				{/* Active Customer & Route Banner */}
				<div
					onClick={() => setCustomerModalOpen(true)}
					className="mb-2 flex shrink-0 cursor-pointer items-center justify-between rounded-lg border border-emerald-500/40 bg-emerald-50/80 p-2 sm:p-2.5 text-xs transition-colors hover:bg-emerald-100/80 dark:border-emerald-800 dark:bg-emerald-950/50"
				>
					<div className="flex items-center gap-1.5 truncate">
						<User className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
						<span className="truncate font-bold text-emerald-900 dark:text-emerald-200">
							{customerDetails?.customerName ||
								(locale === "hi" ? "वाक-इन ग्राहक" : "Walk-in Customer")}
						</span>
						{customerDetails?.routeName && (
							<span className="flex shrink-0 items-center gap-1 rounded bg-emerald-200/60 px-1.5 py-0.5 font-semibold text-[10px] text-emerald-800 dark:bg-emerald-900 dark:text-emerald-300">
								<Route className="h-3 w-3 text-emerald-600" />
								{customerDetails.routeName}
							</span>
						)}
					</div>
					<span className="ml-2 shrink-0 font-bold text-[10px] text-emerald-700 underline">
						{locale === "hi" ? "बदलें" : "Change"}
					</span>
				</div>

				{/* Dedicated Live Products Added Count Banner */}
				{cart.length > 0 && (
					<div className="fade-in slide-in-from-top-1 mb-2 flex shrink-0 animate-in items-center justify-between rounded-lg border border-blue-200/80 bg-gradient-to-r from-blue-50/90 via-indigo-50/50 to-blue-50/90 px-3 py-1.5 text-blue-950 text-xs shadow-xs duration-200 dark:border-blue-900/60 dark:from-blue-950/40 dark:via-indigo-950/30 dark:to-blue-950/40 dark:text-blue-200">
						<div className="flex items-center gap-1.5">
							<span className="relative flex h-2 w-2">
								<span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-blue-400 opacity-75" />
								<span className="relative inline-flex h-2 w-2 rounded-full bg-blue-600" />
							</span>
							<span className="font-semibold text-blue-900 dark:text-blue-200">
								{locale === "hi" ? "कार्ट में जोड़े गए उत्पाद:" : "Products Added:"}
							</span>
							<span className="rounded-md bg-blue-600 px-1.5 py-0.5 font-black text-[11px] text-white shadow-xs">
								{cart.length}{" "}
								{cart.length === 1
									? locale === "hi"
										? "आइटम"
										: "Item"
									: locale === "hi"
										? "आइटम्स"
										: "Items"}
							</span>
						</div>
						<div className="flex items-center gap-1 font-semibold text-[11px] text-blue-800 dark:text-blue-300">
							<span>{locale === "hi" ? "कुल मात्रा:" : "Total Qty:"}</span>
							<span className="rounded bg-blue-200/70 px-2 py-0.5 font-black text-blue-950 dark:bg-blue-900/70 dark:text-blue-100">
								{totalCartQuantity} {locale === "hi" ? "पीस" : "Pcs"}
							</span>
						</div>
					</div>
				)}

				<ScrollArea className="scroll-area-vertical min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-lg bg-muted/20 p-2 sm:p-3">
					<AnimatePresence>
						{cart.length === 0 ? (
							<motion.div
								initial={{ opacity: 0 }}
								animate={{ opacity: 1 }}
								exit={{ opacity: 0 }}
								className="flex h-full flex-col items-center justify-center space-y-4 text-muted-foreground"
							>
								<ShoppingCart className="h-16 w-16 opacity-20" />
								<p>{t.emptyCart}</p>
								<p className="text-xs">{t.scanHint}</p>
							</motion.div>
						) : (
							<div className="touch-pan-y space-y-2.5 pr-1.5 pb-4 sm:pr-4">
								{cart.map((item, index) => {
									const prod = displayCatalog?.find((p) => p.id === item.id);
									const maxStock = Number(prod?.qty_on_hand !== undefined ? prod.qty_on_hand : 999999);
									const isAtMaxStock = item.qty >= maxStock;

									return (
										<motion.div
											key={item.id}
											initial={{ opacity: 0, scale: 0.95, y: 10 }}
											animate={{ opacity: 1, scale: 1, y: 0 }}
											exit={{ opacity: 0, scale: 0.95, y: -10 }}
											className="group flex w-full flex-col gap-2 overflow-hidden rounded-lg border bg-card p-3 shadow-xs transition-all hover:border-primary/40 hover:shadow-sm"
										>
											<div className="flex w-full min-w-0 items-center justify-between gap-2">
												<div className="flex min-w-0 flex-1 items-center gap-1.5">
													<span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/10 font-bold text-[10px] text-primary dark:bg-primary/20">
														#{index + 1}
													</span>
													<div className="flex flex-col min-w-0 flex-1">
														<div
															className="min-w-0 truncate font-semibold text-foreground text-sm"
															title={getLocalizedProductName(item.name, locale)}
														>
															{getLocalizedProductName(item.name, locale)}
														</div>
														{prod && prod.qty_on_hand !== undefined && (
															<span className="text-[10px] text-muted-foreground font-mono">
																{locale === "hi" ? "स्टॉक" : "Stock"}: {prod.qty_on_hand}
															</span>
														)}
														{item.isSlabApplied && (
															<div className="flex flex-col gap-1 mt-0.5">
																<Badge className="bg-purple-100 text-purple-800 border-purple-200 text-[10px] font-bold dark:bg-purple-950 dark:text-purple-300 w-fit">
																	<Layers className="h-2.5 w-2.5 mr-0.5" />
																	Tier ({item.appliedSlab?.minQuantity}
																	{item.appliedSlab?.maxQuantity ? `–${item.appliedSlab.maxQuantity}` : "+"}): ₹
																	{Number(item.price).toFixed(2)}/unit
																	{item.slabSavings > 0 && ` (Save ₹${Number(item.slabSavings).toFixed(2)})`}
																</Badge>
																{(() => {
																	const itemCd = getOfferCountdown(
																		(item as any).slabEndDate || prod?.slabEndDate || (item as any).offerEndDate || prod?.offerEndDate,
																		locale,
																	);
																	if (itemCd) {
																		return (
																			<span className="text-[9px] font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1">
																				<Clock className="h-2.5 w-2.5 animate-pulse text-amber-600 shrink-0" />
																				<span>
																					{locale === "hi"
																						? `वैध: ${itemCd.formattedDate} तक (${itemCd.daysLeft} दिन शेष)`
																						: `Valid: till ${itemCd.formattedDate} (${itemCd.daysLeft}d left)`}
																				</span>
																			</span>
																		);
																	}
																	return null;
																})()}
															</div>
														)}
													</div>
												</div>
												<div className="shrink-0 whitespace-nowrap font-medium text-muted-foreground text-xs">
													₹{Number.parseFloat(item.price).toFixed(2)}{" "}
													{t.unitLabel}
												</div>
											</div>

											<div className="flex w-full min-w-0 items-center justify-between gap-2">
												<WheelStepperWrapper
													onIncrement={() => updateQty(item.id, 1)}
													onDecrement={() => updateQty(item.id, -1)}
													className="flex h-8 items-center rounded-md border bg-background"
												>
													<Button
														variant="ghost"
														size="icon"
														className="h-8 w-8 rounded-none rounded-l-md hover:bg-muted"
														onClick={() => updateQty(item.id, -1)}
														disabled={checkoutMutation.isPending}
													>
														<Minus className="h-3 w-3" />
													</Button>
													<Input
														type="number"
														min={0}
														max={maxStock}
														step="any"
														value={item.qty}
														onChange={(e) => {
															const val = Number.parseFloat(e.target.value);
															if (!isNaN(val) && val > 0) {
																setDirectQty(item.id, val);
															}
														}}
														className="h-8 w-14 cursor-ns-resize border-0 p-0 text-center font-bold text-sm [appearance:textfield] focus-visible:ring-0 focus-visible:ring-offset-0 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
														disabled={checkoutMutation.isPending}
														title="Scroll mouse wheel to adjust"
													/>
													<Button
														variant="ghost"
														size="icon"
														className={`h-8 w-8 rounded-none rounded-r-md hover:bg-muted ${isAtMaxStock ? "opacity-40 cursor-not-allowed" : ""}`}
														onClick={() => updateQty(item.id, 1)}
														disabled={checkoutMutation.isPending || isAtMaxStock}
														title={isAtMaxStock ? (locale === "hi" ? `अधिकतम उपलब्ध स्टॉक: ${maxStock}` : `Maximum available stock: ${maxStock}`) : undefined}
													>
														<Plus className="h-3 w-3" />
													</Button>
												</WheelStepperWrapper>
												<div className="flex items-center gap-3">
													<span className="font-extrabold text-foreground text-sm">
														₹
														{(Number.parseFloat(item.price) * item.qty).toFixed(
															2,
														)}
													</span>
													<Button
														variant="ghost"
														size="icon"
														className="h-8 w-8 text-destructive hover:bg-destructive/10"
														onClick={() => removeFromCart(item.id)}
														disabled={checkoutMutation.isPending}
													>
														<Trash2 className="h-4 w-4" />
													</Button>
												</div>
											</div>
											{/* Wholesale Quick Quantity Chips (+5, +10, +25) */}
											<div className="flex items-center gap-1.5 pt-1">
												<span className="text-[10px] text-muted-foreground font-medium">
													{locale === "hi" ? "त्वरित:" : "Quick:"}
												</span>
												{[5, 10, 25].map((inc) => (
													<button
														key={inc}
														type="button"
														onClick={() => updateQty(item.id, inc)}
														disabled={checkoutMutation.isPending || isAtMaxStock}
														className="h-6 rounded border bg-muted/60 px-2 font-mono text-[10px] font-bold hover:bg-primary/10 hover:text-primary active:scale-95 disabled:opacity-40"
													>
														+{inc}
													</button>
												))}
											</div>
										</motion.div>
									);
								})}
							</div>
						)}
					</AnimatePresence>
				</ScrollArea>

				{/* Cart Bottom Summary Block with Floating Border Toggle */}
				<div className="relative z-10 mt-auto shrink-0 border-t bg-background p-2.5 pt-3 shadow-lg sm:p-3 sm:pt-3.5 sm:shadow-none">
					{/* Circular Toggle Button positioned right on the top border line */}
					<button
						type="button"
						onClick={() => setShowSummaryDetails((prev) => !prev)}
						className="absolute -top-3.5 left-1/2 z-20 flex h-7 w-7 -translate-x-1/2 items-center justify-center rounded-full border border-border bg-background text-muted-foreground shadow-xs transition-all hover:bg-accent hover:text-foreground"
						title={showSummaryDetails ? "Hide breakdown" : "Show breakdown"}
					>
						{showSummaryDetails ? (
							<ChevronUp className="h-4 w-4 text-primary" />
						) : (
							<ChevronDown className="h-4 w-4 text-primary" />
						)}
					</button>

					{/* Expandable Summary Breakdown Rows */}
					<AnimatePresence initial={false}>
						{showSummaryDetails && (
							<motion.div
								initial={{ height: 0, opacity: 0 }}
								animate={{ height: "auto", opacity: 1 }}
								exit={{ height: 0, opacity: 0 }}
								transition={{ duration: 0.2 }}
								className="space-y-1.5 sm:space-y-2 overflow-hidden pt-1"
							>
								{/* Subtotal row */}
								<div className="flex items-center justify-between text-muted-foreground text-xs sm:text-sm">
									<span>{t.subtotal}</span>
									<span className="font-semibold text-foreground">
										₹{subtotal.toFixed(2)}
									</span>
								</div>

								{/* Discount row */}
								<div className="flex items-center justify-between text-xs sm:text-sm">
									<div className="flex flex-wrap items-center gap-1.5">
										<span className="text-muted-foreground">{t.discount}</span>
										{discountValue > 0 ? (
											<div className="flex items-center gap-1">
												<button
													type="button"
													onClick={openDiscountDialog}
													className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 font-medium text-emerald-800 text-[11px] sm:text-xs transition-colors hover:bg-emerald-200"
													title={discountReason || "Discount reason"}
												>
													<span>
														{discountType === "percent"
															? `${discountAmount}%`
															: `₹${discountAmount}`}
													</span>
													{discountReason && (
														<span className="max-w-[100px] truncate opacity-80">
															({discountReason.split(" (")[0]})
														</span>
													)}
													<Edit3 className="ml-0.5 h-2.5 w-2.5" />
												</button>
												<button
													type="button"
													className="flex h-4 w-4 items-center justify-center rounded-full font-bold text-emerald-700 text-xs hover:bg-red-50 hover:text-red-600"
													onClick={clearDiscount}
													title="Remove discount"
												>
													×
												</button>
											</div>
										) : (
											<Button
												variant="outline"
												size="sm"
												className="h-5 sm:h-6 gap-1 border-emerald-300 border-dashed px-1.5 sm:px-2 text-emerald-700 text-[11px] sm:text-xs hover:bg-emerald-50 hover:text-emerald-800"
												onClick={openDiscountDialog}
												disabled={cart.length === 0}
											>
												<Percent className="h-3 w-3" /> {t.editDiscount}
											</Button>
										)}
									</div>
									<span className="font-semibold text-emerald-600">
										{discountValue > 0
											? `− ₹${discountValue.toFixed(2)}`
											: "− ₹0.00"}
									</span>
								</div>

								{/* Extra Charges row */}
								<div className="flex items-center justify-between text-xs sm:text-sm">
									<div className="flex flex-wrap items-center gap-1.5">
										<span className="text-muted-foreground">
											{t.extraCharges}
										</span>
										{extraChargesValue > 0 ? (
											<div className="flex items-center gap-1">
												<button
													type="button"
													onClick={openExtraChargesDialog}
													className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 font-medium text-blue-800 text-[11px] sm:text-xs transition-colors hover:bg-blue-200"
													title={extraChargesReason || "Extra charge reason"}
												>
													<span>₹{extraChargesValue.toFixed(2)}</span>
													{extraChargesReason && (
														<span className="max-w-[100px] truncate opacity-80">
															({extraChargesReason.split(" (")[0]})
														</span>
													)}
													<Edit3 className="ml-0.5 h-2.5 w-2.5" />
												</button>
												<button
													type="button"
													className="flex h-4 w-4 items-center justify-center rounded-full font-bold text-blue-700 text-xs hover:bg-red-50 hover:text-red-600"
													onClick={clearExtraCharges}
													title="Remove extra charges"
												>
													×
												</button>
											</div>
										) : (
											<Button
												variant="outline"
												size="sm"
												className="h-5 sm:h-6 gap-1 border-blue-300 border-dashed px-1.5 sm:px-2 text-blue-700 text-[11px] sm:text-xs hover:bg-blue-50 hover:text-blue-800"
												onClick={openExtraChargesDialog}
												disabled={cart.length === 0}
											>
												<PlusCircle className="h-3 w-3" /> {t.addExtraCharges}
											</Button>
										)}
									</div>
									<span className="font-semibold text-blue-600">
										{extraChargesValue > 0
											? `+ ₹${extraChargesValue.toFixed(2)}`
											: "+ ₹0.00"}
									</span>
								</div>
							</motion.div>
						)}
					</AnimatePresence>

					{/* Total row */}
					<div className="flex items-baseline justify-between border-t pt-1.5 sm:pt-2">
						<div>
							<div className="font-extrabold text-foreground text-lg sm:text-xl">
								{t.total}
							</div>
							{cart.length > 0 && (
								<p className="font-semibold text-[10px] sm:text-[11px] text-blue-600 dark:text-blue-400">
									{cart.length}{" "}
									{cart.length === 1
										? locale === "hi"
											? "उत्पाद"
											: "product"
										: locale === "hi"
											? "उत्पाद"
											: "products"}{" "}
									• {totalCartQuantity} {locale === "hi" ? "कुल पीस" : "units"}
								</p>
							)}
						</div>
						<span className="font-black text-xl text-foreground tracking-tight sm:text-2xl lg:text-3xl">
							₹{total.toFixed(2)}
						</span>
					</div>

					<div className="grid grid-cols-2 gap-2 pt-1.5 sm:pt-2">
						<Button
							variant="secondary"
							size="lg"
							className="w-full h-10 border border-amber-300/80 bg-amber-50 font-semibold text-amber-900 text-xs hover:bg-amber-100 sm:h-11 sm:text-sm dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 shadow-xs"
							onClick={() => {
								suspendMutation.mutate({
									customerId: customerDetails?.customerId,
									items: cart,
									total: total.toString(),
									discountAmount:
										discountValue > 0 ? String(discountValue) : undefined,
									discountReason: discountReason || undefined,
									otherCharges:
										extraChargesValue > 0
											? String(extraChargesValue)
											: undefined,
									otherChargesReason: extraChargesReason || undefined,
								} as any);
							}}
							disabled={cart.length === 0 || suspendMutation.isPending}
						>
							<PauseCircle className="mr-1.5 h-4 w-4 shrink-0 text-amber-600" />
							{suspendMutation.isPending ? t.holding : t.holdBill}
						</Button>
						<Button
							size="lg"
							className="w-full h-10 bg-primary font-bold text-primary-foreground text-xs shadow-xs hover:bg-primary/90 sm:h-11 sm:text-sm"
							onClick={handleCheckout}
							disabled={cart.length === 0 || checkoutMutation.isPending}
						>
							<IndianRupee className="mr-1.5 h-4 w-4 shrink-0" />
							{checkoutMutation.isPending ? t.processing : t.payNow}
						</Button>
					</div>
				</div>
			</div>

			{/* Initial Customer Selection Modal (Page Entry or Manual Trigger) */}
			{customerModalOpen && (
				<PaymentModal
					open={customerModalOpen}
					onOpenChange={setCustomerModalOpen}
					isInitialSelection={true}
					initialCustomerDetails={customerDetails}
					onConfirmCustomer={(cust: any) => {
						setCustomerDetails(cust);
						setCustomerModalOpen(false);
					}}
					onAddItemsToCart={handleAddItemsFromHistory}
				/>
			)}

			{/* Warehouse Daily Offers Modal */}
			<WarehouseOffersModal
				open={warehouseOffersOpen}
				onOpenChange={setWarehouseOffersOpen}
				onAddToCart={handleAddFromOfferModal}
				initialDate={customBillDate || undefined}
			/>

			{/* Checkout Payment Modal */}
			{paymentModalOpen && (
				<PaymentModal
					open={paymentModalOpen}
					onOpenChange={setPaymentModalOpen}
					totalAmount={total}
					initialCustomerDetails={customerDetails}
					onConfirm={finalizeOrder}
					onAddItemsToCart={handleAddItemsFromHistory}
				/>
			)}

			{/* Discount Dialog Modal */}
			<Dialog open={discountModalOpen} onOpenChange={setDiscountModalOpen}>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2 text-lg">
							<Percent className="h-5 w-5 text-emerald-600" />
							{locale === "hi"
								? "छूट एवं कारण (Discount & Reason)"
								: "Discount & Reason"}
						</DialogTitle>
						<DialogDescription>
							{locale === "hi"
								? "छूट राशि / प्रतिशत दर्ज करें और अधिकृत कारण का चयन करें।"
								: "Enter the discount value and specify the authorized reason."}
						</DialogDescription>
					</DialogHeader>

					<div className="space-y-4 py-2">
						{/* Mode Toggle & Input */}
						<div className="space-y-1.5">
							<Label className="font-semibold text-xs">
								{locale === "hi"
									? "छूट का प्रकार एवं मान"
									: "Discount Type & Value"}
							</Label>
							<div className="flex gap-2">
								<div className="flex rounded-md border bg-muted p-0.5">
									<button
										type="button"
										onClick={() => setTempDiscountType("fixed")}
										className={`rounded px-3 py-1 font-semibold text-xs transition-all ${
											tempDiscountType === "fixed"
												? "bg-background text-foreground shadow-sm"
												: "text-muted-foreground hover:text-foreground"
										}`}
									>
										₹ {locale === "hi" ? "राशि" : "Amount"}
									</button>
									<button
										type="button"
										onClick={() => setTempDiscountType("percent")}
										className={`rounded px-3 py-1 font-semibold text-xs transition-all ${
											tempDiscountType === "percent"
												? "bg-background text-foreground shadow-sm"
												: "text-muted-foreground hover:text-foreground"
										}`}
									>
										% {locale === "hi" ? "प्रतिशत" : "Percent"}
									</button>
								</div>
								<div className="relative flex-1">
									<span className="absolute top-2.5 left-3 font-bold text-muted-foreground text-xs">
										{tempDiscountType === "fixed" ? "₹" : "%"}
									</span>
									<Input
										type="number"
										min="0"
										step="any"
										placeholder={tempDiscountType === "fixed" ? "0.00" : "0%"}
										value={tempDiscountVal}
										onChange={(e) => setTempDiscountVal(e.target.value)}
										className="pl-7 font-semibold"
										autoFocus
									/>
								</div>
							</div>
							{/* Live preview */}
							{tempDiscountVal && Number.parseFloat(tempDiscountVal) > 0 && (
								<div className="flex justify-between rounded-md bg-emerald-50 p-2 text-emerald-800 text-xs">
									<span>
										{locale === "hi" ? "लागू छूट:" : "Effective Discount:"}{" "}
										<strong>
											₹
											{(tempDiscountType === "percent"
												? Math.min(
														subtotal,
														(subtotal *
															Number.parseFloat(tempDiscountVal || "0")) /
															100,
													)
												: Math.min(
														subtotal,
														Number.parseFloat(tempDiscountVal || "0"),
													)
											).toFixed(2)}
										</strong>
									</span>
									<span>
										{locale === "hi" ? "नया योग:" : "New Total:"}{" "}
										<strong>
											₹
											{Math.max(
												0,
												subtotal -
													(tempDiscountType === "percent"
														? (subtotal *
																Number.parseFloat(tempDiscountVal || "0")) /
															100
														: Number.parseFloat(tempDiscountVal || "0")) +
													extraChargesValue,
											).toFixed(2)}
										</strong>
									</span>
								</div>
							)}
						</div>

						{/* Predefined Reasons Dropdown */}
						<div className="space-y-1.5">
							<Label
								htmlFor="discountReasonSelect"
								className="flex items-center justify-between font-semibold text-xs"
							>
								<span>
									{locale === "hi"
										? "छूट का कारण (Reason Dropdown)"
										: "Discount Reason Dropdown"}
								</span>
								{tempDiscountReason && (
									<span className="font-bold text-[10px] text-emerald-700">
										✓ {locale === "hi" ? "चयनित" : "Selected"}
									</span>
								)}
							</Label>
							<div className="relative">
								<select
									id="discountReasonSelect"
									value={tempDiscountReason}
									onChange={(e) => {
										const val = e.target.value;
										setTempDiscountReason(val);
										if (val !== "Custom / Other Reason") {
											setTempCustomDiscountReason("");
										}
									}}
									className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1.5 pr-8 font-medium text-xs shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
								>
									<option value="">
										{locale === "hi"
											? "-- अधिकृत छूट कारण चुनें --"
											: "-- Select Authorized Discount Reason --"}
									</option>
									{DISCOUNT_PRESET_REASONS.map((r) => (
										<option key={r} value={r}>
											{r}
										</option>
									))}
								</select>
							</div>
						</div>

						{/* Custom Reason Text */}
						<div className="space-y-1">
							<Label className="text-muted-foreground text-xs">
								{locale === "hi"
									? "अतिरिक्त विवरण / टिप्पणी (वैकल्पिक)"
									: "Custom Note / Details (Optional)"}
							</Label>
							<Input
								type="text"
								placeholder={
									locale === "hi"
										? "जैसे: मैनेजर रोहन द्वारा स्वीकृत"
										: "e.g. Approved by Store Manager Rohan"
								}
								value={tempCustomDiscountReason}
								onChange={(e) => {
									setTempCustomDiscountReason(e.target.value);
									if (tempDiscountReason !== "Custom / Other Reason") {
										setTempDiscountReason("Custom / Other Reason");
									}
								}}
								className="text-xs"
							/>
						</div>
					</div>

					<DialogFooter className="gap-2 sm:gap-0">
						{discountAmount > 0 && (
							<Button
								variant="ghost"
								className="text-destructive hover:bg-destructive/10"
								onClick={clearDiscount}
							>
								{locale === "hi" ? "छूट हटाएं" : "Remove Discount"}
							</Button>
						)}
						<Button
							variant="outline"
							onClick={() => setDiscountModalOpen(false)}
						>
							{t.close}
						</Button>
						<Button
							className="bg-emerald-600 text-white hover:bg-emerald-700"
							onClick={applyDiscount}
						>
							{locale === "hi" ? "छूट लागू करें" : "Apply Discount"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{/* Extra Charges Dialog Modal */}
			<Dialog
				open={extraChargesModalOpen}
				onOpenChange={setExtraChargesModalOpen}
			>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2 text-lg">
							<PlusCircle className="h-5 w-5 text-blue-600" />
							{locale === "hi"
								? "अतिरिक्त शुल्क एवं कारण (Extra Charges)"
								: "Extra Charges & Reason"}
						</DialogTitle>
						<DialogDescription>
							{locale === "hi"
								? "डिलीवरी, पैकेजिंग या अन्य अतिरिक्त शुल्क और उसका कारण जोड़ें।"
								: "Add delivery, packaging, or handling charges with a specified reason."}
						</DialogDescription>
					</DialogHeader>

					<div className="space-y-4 py-2">
						{/* Extra Amount Input */}
						<div className="space-y-1.5">
							<Label className="font-semibold text-xs">
								{locale === "hi"
									? "अतिरिक्त शुल्क राशि (₹)"
									: "Extra Charge Amount (₹)"}
							</Label>
							<div className="relative">
								<span className="absolute top-2.5 left-3 font-bold text-muted-foreground text-xs">
									₹
								</span>
								<Input
									type="number"
									min="0"
									step="any"
									placeholder="0.00"
									value={tempExtraVal}
									onChange={(e) => setTempExtraVal(e.target.value)}
									className="pl-7 font-semibold"
									autoFocus
								/>
							</div>
							{/* Live preview */}
							{tempExtraVal && Number.parseFloat(tempExtraVal) > 0 && (
								<div className="flex justify-between rounded-md bg-blue-50 p-2 text-blue-800 text-xs">
									<span>
										{locale === "hi" ? "अतिरिक्त शुल्क:" : "Extra Charges:"}{" "}
										<strong>
											+₹{Number.parseFloat(tempExtraVal || "0").toFixed(2)}
										</strong>
									</span>
									<span>
										{locale === "hi" ? "नया योग:" : "New Total:"}{" "}
										<strong>
											₹
											{Math.max(
												0,
												subtotal -
													discountValue +
													Number.parseFloat(tempExtraVal || "0"),
											).toFixed(2)}
										</strong>
									</span>
								</div>
							)}
						</div>

						{/* Predefined Reasons Dropdown */}
						<div className="space-y-1.5">
							<Label
								htmlFor="extraChargesReasonSelect"
								className="flex items-center justify-between font-semibold text-xs"
							>
								<span>
									{locale === "hi"
										? "शुल्क का कारण (Category Dropdown)"
										: "Charge Category / Reason Dropdown"}
								</span>
								{tempExtraReason && (
									<span className="font-bold text-[10px] text-blue-700">
										✓ {locale === "hi" ? "चयनित" : "Selected"}
									</span>
								)}
							</Label>
							<div className="relative">
								<select
									id="extraChargesReasonSelect"
									value={tempExtraReason}
									onChange={(e) => {
										const val = e.target.value;
										setTempExtraReason(val);
										if (val !== "Custom / Other Charge") {
											setTempCustomExtraReason("");
										}
									}}
									className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1.5 pr-8 font-medium text-xs shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
								>
									<option value="">
										{locale === "hi"
											? "-- अतिरिक्त शुल्क प्रकार चुनें --"
											: "-- Select Extra Charge Category --"}
									</option>
									{EXTRA_CHARGES_PRESET_REASONS.map((r) => (
										<option key={r} value={r}>
											{r}
										</option>
									))}
								</select>
							</div>
						</div>

						{/* Custom Reason Text */}
						<div className="space-y-1">
							<Label className="text-muted-foreground text-xs">
								{locale === "hi"
									? "अतिरिक्त विवरण / टिप्पणी (वैकल्पिक)"
									: "Custom Note / Details (Optional)"}
							</Label>
							<Input
								type="text"
								placeholder={
									locale === "hi"
										? "जैसे: 5 किमी दूर विशेष डिलीवरी"
										: "e.g. 5km special express delivery"
								}
								value={tempCustomExtraReason}
								onChange={(e) => {
									setTempCustomExtraReason(e.target.value);
									if (tempExtraReason !== "Custom / Other Charge") {
										setTempExtraReason("Custom / Other Charge");
									}
								}}
								className="text-xs"
							/>
						</div>
					</div>

					<DialogFooter className="gap-2 sm:gap-0">
						{extraChargesAmount > 0 && (
							<Button
								variant="ghost"
								className="text-destructive hover:bg-destructive/10"
								onClick={clearExtraCharges}
							>
								{locale === "hi" ? "शुल्क हटाएं" : "Remove Charges"}
							</Button>
						)}
						<Button
							variant="outline"
							onClick={() => setExtraChargesModalOpen(false)}
						>
							{t.close}
						</Button>
						<Button
							className="bg-blue-600 text-white hover:bg-blue-700"
							onClick={applyExtraCharges}
						>
							{locale === "hi" ? "शुल्क जोड़ें" : "Apply Charges"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{/* Product Details & Full Description Modal */}
			<Dialog
				open={!!detailsProduct}
				onOpenChange={(open) => {
					if (!open) setDetailsProduct(null);
				}}
			>
				<DialogContent className="max-w-md p-5 sm:max-w-lg">
					{detailsProduct && (
						<>
							<DialogHeader className="space-y-1.5 border-b pb-2">
								<div className="flex items-center justify-between gap-2">
									<span className="rounded bg-primary/10 px-2 py-0.5 font-bold font-mono text-primary text-xs dark:bg-primary/20">
										#{detailsProduct.id}
									</span>
									{detailsProduct.category && (
										<span className="rounded-full bg-muted px-2.5 py-0.5 font-semibold text-muted-foreground text-xs">
											{detailsProduct.category}
										</span>
									)}
								</div>
								<DialogTitle className="font-bold text-base text-foreground sm:text-lg">
									{detailsProduct.name}
								</DialogTitle>
								<DialogDescription className="text-muted-foreground text-xs">
									{locale === "hi"
										? "उत्पाद का पूरा विवरण एवं मूल्य जानकारी"
										: "Complete product specifications, pricing, and description"}
								</DialogDescription>
							</DialogHeader>

							<div className="space-y-4 py-2 text-sm">
								{/* Price & Offers Box */}
								<div className="space-y-2 rounded-xl border bg-muted/30 p-3.5">
									<div className="flex items-baseline justify-between">
										<span className="font-semibold text-muted-foreground text-xs">
											{locale === "hi"
												? "बिक्री मूल्य (Selling Price)"
												: "Selling Price"}
										</span>
										<div className="text-right">
											{detailsProduct.hasDailyOffer ? (
												<div className="flex items-baseline gap-2">
													<span className="font-semibold text-muted-foreground text-sm line-through">
														₹
														{Number.parseFloat(
															detailsProduct.originalPrice ||
																detailsProduct.price,
														).toFixed(2)}
													</span>
													<span className="font-extrabold text-rose-600 text-xl dark:text-rose-400">
														₹
														{Number.parseFloat(
															detailsProduct.offerPrice,
														).toFixed(2)}
													</span>
												</div>
											) : (
												<span className="font-extrabold text-primary text-xl">
													₹{Number.parseFloat(detailsProduct.price).toFixed(2)}
												</span>
											)}
											{detailsProduct.unit && (
												<span className="ml-1 text-muted-foreground text-xs">
													/ {detailsProduct.unit}
												</span>
											)}
										</div>
									</div>

									{detailsProduct.hasDailyOffer && (
										<div className="flex items-center gap-1.5 border-t border-dashed pt-1">
											<span className="inline-flex items-center gap-0.5 rounded bg-rose-500/15 px-2 py-0.5 font-bold text-rose-600 text-xs dark:text-rose-400">
												<Tag className="h-3 w-3" />
												{detailsProduct.dailyOfferPercent}% OFF
											</span>
											{detailsProduct.dailyOfferReason && (
												<span className="text-muted-foreground text-xs">
													{detailsProduct.dailyOfferReason}
												</span>
											)}
										</div>
									)}

									{/* Volume Slab Pricing Table */}
									{detailsProduct.slabs && detailsProduct.slabs.length > 0 && (
										<div className="rounded-lg border border-purple-200/80 bg-purple-50/50 p-3 space-y-2.5 dark:border-purple-900/60 dark:bg-purple-950/20">
											<div className="flex items-center justify-between text-xs font-bold text-purple-900 dark:text-purple-200">
												<span className="flex items-center gap-1.5">
													<Layers className="h-4 w-4 text-purple-600 dark:text-purple-400" />
													<span>{locale === "hi" ? "थोक दर स्लैब (Volume Slab Pricing)" : "Volume Slab Pricing (थोक दर स्लैब)"}</span>
												</span>
												<span className="text-[10px] text-muted-foreground font-normal">
													{detailsProduct.slabs.length} Tiers Available
												</span>
											</div>

											{/* Call Guidance & Validity Window */}
											{(() => {
												const cd = getOfferCountdown(
													detailsProduct.slabEndDate || detailsProduct.offerEndDate,
													locale,
												);
												if (cd) {
													return (
														<div className="flex items-center justify-between rounded-md bg-amber-500/15 p-2 text-xs font-semibold text-amber-900 border border-amber-300 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800">
															<div className="flex items-center gap-1.5">
																<Clock className="h-4 w-4 text-amber-600 animate-pulse shrink-0" />
																<span>
																	{locale === "hi"
																		? `फ़ोन कॉल पर ग्राहक को बताएं: ऑफ़र केवल ${cd.formattedDate} तक मान्य है!`
																		: `Sales Pitch on Call: Offer valid strictly until ${cd.formattedDate}!`}
																</span>
															</div>
															<span className="font-extrabold font-mono bg-amber-200/80 dark:bg-amber-900/80 px-2 py-0.5 rounded text-amber-950 dark:text-amber-100 text-[11px] shrink-0">
																{locale === "hi" ? `${cd.daysLeft} दिन शेष` : `${cd.daysLeft} days left`}
															</span>
														</div>
													);
												}
												return (
													<div className="flex items-center justify-between rounded-md bg-white/80 dark:bg-slate-900/80 p-2 text-xs text-muted-foreground border border-purple-100 dark:border-purple-900/50">
														<div className="flex items-center gap-1.5">
															<Calendar className="h-4 w-4 text-purple-600 shrink-0" />
															<span>
																{locale === "hi"
																	? "नियमित थोक दर (कोई अंतिम तिथि निर्धारित नहीं)"
																	: "Standard volume rate (Ongoing regular rate)"}
															</span>
														</div>
														<span className="font-semibold text-emerald-600 dark:text-emerald-400 text-[11px]">
															{locale === "hi" ? "स्थाई दर" : "Ongoing Rate"}
														</span>
													</div>
												);
											})()}

											<div className="overflow-hidden rounded-md border border-purple-200 dark:border-purple-800 bg-white dark:bg-slate-900">
												<table className="w-full text-left text-xs">
													<thead className="bg-purple-100/70 dark:bg-purple-950 text-purple-900 dark:text-purple-200 text-[10px] uppercase font-bold">
														<tr>
															<th className="px-3 py-1.5">Min Qty</th>
															<th className="px-3 py-1.5">Max Qty</th>
															<th className="px-3 py-1.5">Rate / Unit</th>
															<th className="px-3 py-1.5 text-right">Discount</th>
														</tr>
													</thead>
													<tbody className="divide-y divide-purple-100 dark:divide-purple-900/60 font-mono text-[11px]">
														{detailsProduct.slabs.map((slab: any, idx: number) => {
															const regPrice = Number.parseFloat(detailsProduct.originalPrice || detailsProduct.price || "0");
															const slabP = Number(slab.unitPrice);
															const pct = regPrice > slabP ? Math.round(((regPrice - slabP) / regPrice) * 100) : 0;
															return (
																<tr key={idx} className="hover:bg-purple-50/50 dark:hover:bg-purple-950/40">
																	<td className="px-3 py-1.5 font-bold">{slab.minQuantity} {detailsProduct.unit || "units"}</td>
																	<td className="px-3 py-1.5">{slab.maxQuantity ? `${slab.maxQuantity} ${detailsProduct.unit || "units"}` : "Unlimited (+)"}</td>
																	<td className="px-3 py-1.5 font-bold text-emerald-600 dark:text-emerald-400">₹{slabP.toFixed(2)}</td>
																	<td className="px-3 py-1.5 text-right font-bold text-purple-600 dark:text-purple-400">{pct > 0 ? `${pct}% off` : "Standard"}</td>
																</tr>
															);
														})}
													</tbody>
												</table>
											</div>
										</div>
									)}
								</div>

								{/* Full Description Section */}
								<div className="space-y-1.5">
									<Label className="flex items-center gap-1.5 font-semibold text-foreground text-xs">
										<Info className="h-3.5 w-3.5 text-primary" />
										{locale === "hi"
											? "पूरा उत्पाद विवरण (Full Description)"
											: "Full Product Description"}
									</Label>
									<div className="max-h-[160px] min-h-[60px] overflow-y-auto whitespace-pre-wrap rounded-lg border bg-background p-3 text-foreground/90 text-xs leading-relaxed sm:text-sm">
										{detailsProduct.description || (
											<span className="text-muted-foreground italic">
												{locale === "hi"
													? "कोई अतिरिक्त विवरण उपलब्ध नहीं है।"
													: "No additional description provided."}
											</span>
										)}
									</div>
								</div>

								{/* Technical / Inventory Badges */}
								<div className="grid grid-cols-2 gap-2 text-xs">
									<div className="space-y-0.5 rounded-lg border bg-muted/20 p-2.5">
										<span className="text-[11px] text-muted-foreground">
											{locale === "hi" ? "माप इकाई (Unit)" : "Measurement Unit"}
										</span>
										<p className="font-semibold text-foreground">
											{detailsProduct.unit || "Pcs"}{" "}
											{detailsProduct.is_weighted ? "(Weighted)" : ""}
										</p>
									</div>
									<div className="space-y-0.5 rounded-lg border bg-muted/20 p-2.5">
										<span className="text-[11px] text-muted-foreground">
											{locale === "hi" ? "बारकोड / एसकेयू" : "Barcode / SKU"}
										</span>
										<p className="truncate font-mono font-semibold text-foreground">
											{detailsProduct.barcode ||
												detailsProduct.sku ||
												`#${detailsProduct.id}`}
										</p>
									</div>
								</div>
							</div>

							<DialogFooter className="flex flex-row items-center justify-between gap-2 border-t pt-2 sm:gap-0">
								<Button
									variant="outline"
									size="sm"
									onClick={() => setDetailsProduct(null)}
								>
									{locale === "hi" ? "बंद करें" : "Close"}
								</Button>

								{(() => {
									const inCartItem = cart.find(
										(i) => i.id === detailsProduct.id,
									);
									if (inCartItem) {
										return (
											<div className="flex items-center gap-2">
												<span className="font-bold text-emerald-700 text-xs dark:text-emerald-300">
													In Cart: {inCartItem.qty}{" "}
													{detailsProduct.unit || "Pcs"}
												</span>
												<Button
													size="sm"
													className="gap-1 bg-emerald-600 text-white hover:bg-emerald-700"
													onClick={() => {
														addToCart(detailsProduct, 1);
														toast.success(
															`Added 1 more ${detailsProduct.name}`,
														);
													}}
												>
													<Plus className="h-3.5 w-3.5" />
													{locale === "hi" ? "+1 जोड़ें" : "Add +1"}
												</Button>
											</div>
										);
									}
									return (
										<Button
											size="sm"
											className="gap-1.5 bg-primary text-primary-foreground"
											onClick={() => {
												addToCart(detailsProduct, 1);
												toast.success(
													locale === "hi"
														? `${detailsProduct.name} कार्ट में जोड़ा गया!`
														: `Added ${detailsProduct.name} to cart!`,
												);
											}}
										>
											<Plus className="h-3.5 w-3.5" />
											{locale === "hi" ? "कार्ट में जोड़ें" : "Add to Cart"}
										</Button>
									);
								})()}
							</DialogFooter>
						</>
					)}
				</DialogContent>
			</Dialog>
		</PageTransition>
	);
}

export default function POSPage() {
	return (
		<Suspense
			fallback={
				<div className="flex h-[calc(100vh-64px)] w-full items-center justify-center">
					<Loader2 className="h-8 w-8 animate-spin text-primary" />
				</div>
			}
		>
			<POSContent />
		</Suspense>
	);
}
