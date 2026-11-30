"use client";

import { Button } from "@evaluna/ui/components/button";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@evaluna/ui/components/card";
import { Input } from "@evaluna/ui/components/input";
import { useQuery } from "@tanstack/react-query";
import { BarcodeIcon, CameraIcon, Loader2Icon, PlusIcon, RotateCcwIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { CameraBarcodeScannerModal } from "@/components/ui/CameraBarcodeScannerModal";
import { VoiceSearchButton } from "@/components/ui/VoiceSearchButton";
import { useTRPC } from "@/lib/trpc/client";
import { playScanBeep } from "@/lib/sound-feedback";
import { formatCurrency } from "@/lib/utils";
import { AddCustomerDialog } from "./add-customer-dialog";
import { CheckoutDialog } from "./checkout-dialog";
import { InventorySearchDialog } from "./inventory-search-dialog";

export default function BillerPOSPage() {
	const trpc = useTRPC();
	const [showCustomerDialog, setShowCustomerDialog] = useState(false);
	const [showInventoryDialog, setShowInventoryDialog] = useState(false);
	const [showCheckoutDialog, setShowCheckoutDialog] = useState(false);
	const [showCameraScanner, setShowCameraScanner] = useState(false);
	const [isSearchingBarcode, setIsSearchingBarcode] = useState(false);
	const [isRepeatingOrder, setIsRepeatingOrder] = useState(false);
	const [barcodeInput, setBarcodeInput] = useState("");
	const barcodeInputRef = useRef<HTMLInputElement | null>(null);

	const { data: quickCatalog } = useQuery({
		queryKey: ["biller", "quick-catalog"],
		queryFn: () => trpc.pos.catalog.query(),
		staleTime: 5 * 60 * 1000,
		refetchOnWindowFocus: false,
	});

	const [customer, setCustomer] = useState<{ id: number; name: string } | null>(
		null,
	);
	const [cart, setCart] = useState<
		Array<{
			id: number;
			name: string;
			price: number;
			cartQuantity: number;
		}>
	>([]);

	const handleCustomerSelected = (id: number, name: string) => {
		setCustomer({ id, name });
		setShowCustomerDialog(false);
	};

	const handleAddToCart = (
		items: Array<{
			id: number;
			name: string;
			price: number;
			quantity: number;
		}>,
	) => {
		setCart((prev) => {
			let newCart = [...prev];
			items.forEach((item) => {
				const existingItemIndex = newCart.findIndex((i) => i.id === item.id);
				if (existingItemIndex > -1) {
					const existingItem = newCart[existingItemIndex];
					const updatedItem = {
						...existingItem,
						cartQuantity: existingItem.cartQuantity + item.quantity,
					};
					newCart.splice(existingItemIndex, 1);
					newCart = [updatedItem, ...newCart];
				} else {
					newCart = [
						{
							id: item.id,
							name: item.name,
							price: item.price,
							cartQuantity: item.quantity,
						},
						...newCart,
					];
				}
			});
			return newCart;
		});
		setShowInventoryDialog(false);
	};

	const handleCameraScanBarcode = async (scannedBarcode: string) => {
		setIsSearchingBarcode(true);
		try {
			const data = await trpc.pos.inventory.query({
				search: scannedBarcode,
				limit: 10,
			});

			if (data && data.length > 0) {
				const product =
					data.find((p) => p.barcode === scannedBarcode) || data[0];
				handleAddToCart([
					{
						id: product.id,
						name: product.name,
						price: Number(product.price) || 0,
						quantity: 1,
					},
				]);
				playScanBeep();
				toast.success(`Added ${product.name} to cart!`);
			} else {
				toast.error(`No product found matching barcode: ${scannedBarcode}`);
			}
		} catch (err) {
			console.error("Error scanning barcode product:", err);
			toast.error("Failed to query product by barcode");
		} finally {
			setIsSearchingBarcode(false);
		}
	};

	const handleManualBarcodeSubmit = (e: React.FormEvent) => {
		e.preventDefault();
		if (!barcodeInput.trim()) return;
		handleCameraScanBarcode(barcodeInput.trim());
		setBarcodeInput("");
	};

	const handleRepeatLastOrder = async () => {
		if (!customer?.id || isRepeatingOrder) return;
		setIsRepeatingOrder(true);
		try {
			const [last, catalogItems] = await Promise.all([
				trpc.pos.lastCustomerOrder.query({ customerId: customer.id }),
				trpc.pos.catalog.query(),
			]);
			if (!last || !last.items || last.items.length === 0) {
				toast.info("No previous order found for this customer");
				return;
			}
			const matchedItems: Array<{
				id: number;
				name: string;
				price: number;
				quantity: number;
			}> = [];
			for (const row of last.items) {
				const prod = catalogItems.find((p: any) => p.id === row.productId);
				if (prod) {
					matchedItems.push({
						id: prod.id,
						name: prod.name,
						price: Number(prod.price) || 0,
						quantity: row.quantity,
					});
				}
			}
			if (matchedItems.length > 0) {
				handleAddToCart(matchedItems);
				toast.success(`Loaded ${matchedItems.length} item(s) from last bill (#${last.orderId})`);
			} else {
				toast.warning("Previous order items are unavailable in catalog");
			}
		} catch (err) {
			console.error("Error repeating last order:", err);
			toast.error("Failed to load last order");
		} finally {
			setIsRepeatingOrder(false);
		}
	};

	const billerShortcutRef = useRef({
		openCheckout: () => {},
	});
	billerShortcutRef.current.openCheckout = () => {
		if (cart.length === 0) {
			toast.error("Cart is empty");
			return;
		}
		setShowCheckoutDialog(true);
	};

	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === "F2") {
				e.preventDefault();
				barcodeInputRef.current?.focus();
				barcodeInputRef.current?.select();
			} else if (e.key === "F8") {
				e.preventDefault();
				billerShortcutRef.current.openCheckout();
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, []);

	const handleRemoveFromCart = (id: number) => {
		setCart((prev) => prev.filter((item) => item.id !== id));
	};

	const handleQuantityChange = (id: number, quantity: number) => {
		setCart((prev) =>
			prev.map((item) =>
				item.id === id ? { ...item, cartQuantity: quantity } : item,
			),
		);
	};

	const subtotal = cart.reduce(
		(total, item) => total + item.price * item.cartQuantity,
		0,
	);
	const totalQuantity = cart.reduce(
		(total, item) => total + item.cartQuantity,
		0,
	);
	const tax = subtotal * 0.1;
	const total = subtotal + tax;

	const handleSaleComplete = () => {
		setCart([]);
		setCustomer(null);
	};

	return (
		<div className="container mx-auto space-y-6 p-6">
			{/* Page Header */}
			<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
				<div>
					<h1 className="font-bold text-2xl tracking-tight sm:text-3xl">
						Billing & POS Terminal
					</h1>
					<p className="text-muted-foreground text-xs sm:text-sm">
						Point of sale checkout terminal with camera barcode scanning &
						customer billing
					</p>
				</div>

				<div className="flex items-center gap-2">
					<Button
						className="w-full gap-2 bg-blue-600 text-white shadow-md hover:bg-blue-700 sm:w-auto"
						onClick={() => setShowCameraScanner(true)}
					>
						<CameraIcon className="h-4 w-4" /> Scan Barcode with Camera
					</Button>
				</div>
			</div>

			{/* Quick Barcode Scan Bar */}
			<form onSubmit={handleManualBarcodeSubmit} className="flex flex-col gap-2 sm:flex-row">
				<div className="relative flex-1">
					<BarcodeIcon className="absolute top-3 left-3 h-4 w-4 text-muted-foreground" />
					<Input
						ref={barcodeInputRef}
						placeholder="Scan barcode or type EAN/SKU number (F2)..."
						className="pl-9 text-xs sm:text-sm"
						value={barcodeInput}
						onChange={(e) => setBarcodeInput(e.target.value)}
					/>
				</div>
				<div className="flex items-center gap-2">
					<VoiceSearchButton
						className="h-10 w-10 shrink-0 p-0"
						onTranscript={(text) => {
							setBarcodeInput(text);
							handleCameraScanBarcode(text);
						}}
					/>
					<Button type="submit" disabled={isSearchingBarcode} variant="secondary" className="flex-1 sm:w-auto">
						{isSearchingBarcode ? (
							<Loader2Icon className="h-4 w-4 animate-spin" />
						) : (
							"Scan Item"
						)}
					</Button>
				</div>
			</form>

			{/* Top Fast-Moving Quick-Add Strip */}
			{quickCatalog && quickCatalog.length > 0 && (
				<div className="scrollbar-thin flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
					<span className="shrink-0 font-bold text-amber-600 dark:text-amber-400">
						⚡ Quick Add:
					</span>
					{quickCatalog
						.filter((p: any) => Number(p.qty_on_hand ?? 1) > 0)
						.slice(0, 8)
						.map((p: any) => (
							<button
								key={`biller-quick-${p.id}`}
								type="button"
								onClick={() => {
									handleAddToCart([
										{
											id: p.id,
											name: p.name,
											price: Number(p.offerPrice || p.price) || 0,
											quantity: 1,
										},
									]);
									toast.success(`+1 ${p.name}`);
								}}
								className="shrink-0 inline-flex items-center gap-1 rounded-md border border-amber-300/60 bg-amber-50/60 px-2.5 py-1 font-medium text-amber-950 hover:bg-amber-100 active:scale-95 transition-all dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200"
							>
								<PlusIcon className="h-3 w-3 text-amber-600" />
								<span className="max-w-[120px] truncate">{p.name}</span>
								<span className="font-mono text-[10px] opacity-75">
									₹{Number(p.offerPrice || p.price || 0).toFixed(0)}
								</span>
							</button>
						))}
				</div>
			)}

			<div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
				{/* Customer Section */}
				<Card className="border-border/50 shadow-sm lg:col-span-1">
					<CardHeader>
						<CardTitle className="text-base sm:text-lg">Customer Details</CardTitle>
					</CardHeader>
					<CardContent>
						<div className="space-y-4">
							{customer ? (
								<div className="rounded-lg border bg-muted/30 p-3 sm:p-4">
									<div className="font-semibold text-sm sm:text-base">{customer.name}</div>
									<div className="mt-0.5 text-muted-foreground text-xs">
										ID: #{customer.id}
									</div>
									<div className="mt-3 flex flex-wrap gap-2">
										<Button
											variant="outline"
											size="sm"
											onClick={handleRepeatLastOrder}
											disabled={isRepeatingOrder}
											className="gap-1.5 border-blue-500/40 bg-blue-50/60 text-blue-800 hover:bg-blue-100 dark:bg-blue-950/40 dark:text-blue-300"
										>
											{isRepeatingOrder ? (
												<Loader2Icon className="h-3.5 w-3.5 animate-spin" />
											) : (
												<RotateCcwIcon className="h-3.5 w-3.5" />
											)}
											Repeat Last Order
										</Button>
										<Button
											variant="outline"
											size="sm"
											onClick={() => setCustomer(null)}
										>
											Change Customer
										</Button>
									</div>
								</div>
							) : (
								<Button
									className="w-full bg-blue-600 text-white hover:bg-blue-700"
									onClick={() => setShowCustomerDialog(true)}
								>
									Select / Add Customer
								</Button>
							)}
						</div>
					</CardContent>
				</Card>

				{/* Cart Section */}
				<Card className="border-border/50 shadow-sm lg:col-span-2">
					<CardHeader className="flex flex-row items-center justify-between">
						<div className="flex items-center gap-2">
							<CardTitle className="text-base sm:text-lg">
								Cart
							</CardTitle>
							{cart.length > 0 ? (
								<div className="flex items-center gap-1.5">
									<span className="inline-flex items-center rounded-full bg-blue-600 px-2.5 py-0.5 text-xs font-bold text-white shadow-xs">
										{cart.length} {cart.length === 1 ? "Product" : "Products"}
									</span>
									<span className="inline-flex items-center rounded-full border border-blue-500/30 bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">
										{totalQuantity} Qty
									</span>
								</div>
							) : (
								<span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
									0 Items
								</span>
							)}
						</div>
						<div className="font-bold text-blue-600 text-lg sm:text-xl dark:text-blue-400">
							{formatCurrency(total, "en")}
						</div>
					</CardHeader>
					<CardContent>
						{cart.length === 0 ? (
							<div className="flex flex-col items-center justify-center gap-2 py-8 text-center text-muted-foreground sm:py-12">
								<BarcodeIcon className="h-8 w-8 text-blue-500 opacity-30 sm:h-10 sm:w-10" />
								<p className="font-medium text-sm sm:text-base">
									Your billing cart is empty
								</p>
								<p className="text-muted-foreground text-xs">
									Scan item barcode using phone camera or click Add Items below
								</p>
							</div>
						) : (
							<div className="space-y-4">
								{cart.map((item) => (
									<div
										key={item.id}
										className="flex flex-col gap-2 rounded-lg border p-3 hover:bg-muted/30 sm:flex-row sm:items-center sm:justify-between sm:p-4"
									>
										<div className="min-w-0 flex-1">
											<div className="truncate font-semibold text-sm sm:text-base">{item.name}</div>
											<div className="mt-0.5 text-muted-foreground text-xs">
												{formatCurrency(item.price, "en")} × {item.cartQuantity}
											</div>
										</div>
										<div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
											<div className="flex items-center gap-1">
												{[5, 10, 25].map((inc) => (
													<button
														key={inc}
														type="button"
														onClick={() =>
															handleQuantityChange(
																item.id,
																Number(item.cartQuantity || 0) + inc,
															)
														}
														className="h-7 rounded border bg-muted/50 px-1.5 font-mono text-[10px] font-bold hover:bg-muted active:scale-95"
													>
														+{inc}
													</button>
												))}
											</div>
											<Input
												type="number"
												step="any"
												min="0.001"
												max="9999"
												value={item.cartQuantity}
												onChange={(e) =>
													handleQuantityChange(
														item.id,
														Number.parseFloat(e.target.value) || 0,
													)
												}
												className="h-8 w-16 text-center text-xs"
											/>
											<Button
												variant="outline"
												size="sm"
												className="h-8 text-xs text-destructive hover:bg-destructive/10"
												onClick={() => handleRemoveFromCart(item.id)}
											>
												Remove
											</Button>
										</div>
									</div>
								))}

								<div className="space-y-2 border-t pt-4">
									<div className="flex justify-between text-xs sm:text-sm">
										<span>Subtotal:</span>
										<span className="font-medium">
											{formatCurrency(subtotal, "en")}
										</span>
									</div>
									<div className="flex justify-between text-xs sm:text-sm">
										<span>Tax (10%):</span>
										<span className="font-medium">
											{formatCurrency(tax, "en")}
										</span>
									</div>
									<div className="flex justify-between border-t pt-2 font-bold text-base sm:text-lg">
										<span>Total Payable:</span>
										<span className="text-blue-600 dark:text-blue-400">
											{formatCurrency(total, "en")}
										</span>
									</div>
								</div>

								<Button
									className="mt-4 w-full bg-green-600 text-sm font-semibold text-white shadow-md hover:bg-green-700 sm:text-base"
									size="lg"
									onClick={() => setShowCheckoutDialog(true)}
									disabled={!customer}
								>
									{!customer
										? "Select Customer to Checkout"
										: "Proceed to Checkout & Pay"}
								</Button>
							</div>
						)}
					</CardContent>
				</Card>
			</div>

			{/* Action Buttons */}
			<div className="flex flex-col-reverse justify-between gap-3 sm:flex-row sm:items-center sm:gap-4">
				<div className="flex flex-wrap gap-2">
					<Button
						variant="outline"
						size="sm"
						className="flex-1 text-xs sm:flex-initial sm:text-sm"
						onClick={() => setShowInventoryDialog(true)}
					>
						Search Inventory Catalog
					</Button>
					<Button
						variant="outline"
						size="sm"
						className="flex-1 gap-2 border-blue-600 text-xs text-blue-600 hover:bg-blue-50 sm:flex-initial sm:text-sm"
						onClick={() => setShowCameraScanner(true)}
					>
						<CameraIcon className="h-4 w-4" /> Phone Camera Scanner
					</Button>
				</div>

				<Button
					variant="outline"
					size="sm"
					className="border-destructive/30 text-xs text-destructive hover:bg-destructive/10 sm:text-sm"
					onClick={() => {
						setCart([]);
						setCustomer(null);
					}}
				>
					Clear Cart
				</Button>
			</div>

			{/* Dialogs */}
			<AddCustomerDialog
				open={showCustomerDialog}
				onOpenChange={setShowCustomerDialog}
				onCustomerSelected={handleCustomerSelected}
			/>

			<InventorySearchDialog
				open={showInventoryDialog}
				onOpenChange={setShowInventoryDialog}
				onConfirm={handleAddToCart}
			/>

			<CheckoutDialog
				open={showCheckoutDialog}
				onOpenChange={setShowCheckoutDialog}
				cart={cart}
				customerId={customer?.id || null}
				onSuccess={handleSaleComplete}
			/>

			{/* Phone/Webcam Camera Barcode Scanner Modal */}
			<CameraBarcodeScannerModal
				open={showCameraScanner}
				onOpenChange={setShowCameraScanner}
				onScan={handleCameraScanBarcode}
				title="POS Camera Barcode Scanner"
				description="Point your phone or webcam camera at product barcode tags to add items directly to POS cart."
			/>
		</div>
	);
}
