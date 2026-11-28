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
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@evaluna/ui/components/dialog";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@evaluna/ui/components/table";
import JsBarcode from "jsbarcode";
import {
	BoxIcon,
	Building2Icon,
	CalendarIcon,
	CheckCircle2Icon,
	ClockIcon,
	FileCheck2Icon,
	Loader2Icon,
	MapPinIcon,
	PackageIcon,
	PhoneIcon,
	PrinterIcon,
	RouteIcon,
	ScaleIcon,
	SearchIcon,
	ShieldCheckIcon,
	TagIcon,
	TruckIcon,
	UserIcon,
	ZapIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import QRCode from "qrcode";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { PageTransition, StaggerItem, StaggerList } from "@/lib/animations";
import {
	PackVerificationModal,
	type PackVerificationParcel,
} from "@/components/packer/PackVerificationModal";
import { useTRPC } from "@/lib/trpc/client";

export default function PackerPendingPage() {
	const t = useTranslations("packer");
	const tCommon = useTranslations("common");
	const trpc = useTRPC();
	const {
		data: pendingList,
		isLoading,
		error,
		refetch,
	} = trpc.packer.getPendingToPack.useQuery(undefined, {
		staleTime: 300000, });

	const claimPackMutation = trpc.packer.claimNextPackTask.useMutation({
		onSuccess: (data) => {
			toast.success(
				`Claimed parcel ${data.parcel.order_ref} from packing queue!`,
			);
			setSelectedPickList(data.parcel);
		},
		onError: (err) => {
			toast.error(err.message || "No pending parcels available in the queue.");
		},
	});

	const [printPackage, setPrintPackage] = useState<{
		number: string;
		orderRef: string;
		customerName?: string;
		customerPhone?: string;
		customerAddress?: string;
		driverName?: string;
		routeName?: string;
		vehiclePlate?: string;
		weight?: string;
		dimensions?: string;
		items?: Array<any>;
	} | null>(null);
	const printSvgRef = useRef<SVGSVGElement | null>(null);
	const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string>("");

	const [lastPackedWeight, setLastPackedWeight] = useState("1.5");
	const [lastPackedDimensions, setLastPackedDimensions] =
		useState("30x20x10 cm");

	const packMutation = trpc.packer.packOrder.useMutation({
		onSuccess: (data) => {
			refetch();
			if (selectedPickList) {
				setPrintPackage({
					number: data.package_number,
					orderRef: selectedPickList.order_ref,
					customerName: selectedPickList.customerName,
					customerPhone: selectedPickList.customerPhone,
					customerAddress: selectedPickList.customerAddress,
					driverName: selectedPickList.driverName,
					routeName: selectedPickList.routeName,
					vehiclePlate: selectedPickList.vehiclePlate,
					weight: lastPackedWeight,
					dimensions: lastPackedDimensions,
					items: selectedPickList.items,
				});
			}
			setSelectedPickList(null);

			// Trigger print window after label renders
			setTimeout(() => {
				window.print();
			}, 400);
		},
	});

	useEffect(() => {
		if (printSvgRef.current && printPackage?.number) {
			try {
				JsBarcode(printSvgRef.current, printPackage.number, {
					format: "CODE128",
					width: 2,
					height: 50,
					displayValue: true,
					fontSize: 12,
					margin: 5,
				});
			} catch (e) {
				console.error("Barcode print error:", e);
			}
		}
	}, [printPackage]);
	useEffect(() => {
		if (printPackage?.number) {
			QRCode.toDataURL(
				printPackage.number,
				{ width: 140, margin: 1, color: { dark: "#000000", light: "#ffffff" } },
				(err, url) => {
					if (!err && url) setQrCodeDataUrl(url);
				},
			);
		}
	}, [printPackage]);

	const [selectedPickList, setSelectedPickList] =
		useState<PackVerificationParcel | null>(null);
	const [searchQuery, setSearchQuery] = useState("");

	const handleConfirmPack = (data: {
		order_id: number;
		pick_list_id?: number;
		weight: number;
		dimensions: string;
		package_type?: string;
		notes?: string;
	}) => {
		setLastPackedWeight(String(data.weight));
		setLastPackedDimensions(data.dimensions);
		packMutation.mutate({
			pick_list_id: data.pick_list_id,
			order_id: data.order_id,
			weight: data.weight,
			dimensions: data.dimensions,
			package_type: data.package_type,
			packing_notes: data.notes,
		});
	};

	const filteredList = pendingList?.filter(
		(pl) =>
			pl.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
			pl.order_ref.toLowerCase().includes(searchQuery.toLowerCase()) ||
			(pl.customerName &&
				pl.customerName.toLowerCase().includes(searchQuery.toLowerCase())),
	);

	return (
		<PageTransition className="flex w-full min-w-0 max-w-full flex-col gap-4 sm:gap-6">
			{/* Printable Thermal-Optimized Unified Packing Slip & Shipping Label */}
			<div className="hidden print:fixed print:inset-0 print:z-[9999] print:flex print:items-start print:justify-center print:bg-white print:p-2">
				<style
					dangerouslySetInnerHTML={{
						__html: `
					@media print {
						@page { size: 100mm 150mm; margin: 2mm; }
						body { margin: 0; padding: 0; }
					}
				`,
					}}
				/>
				{printPackage && (
					<div className="w-full max-w-[360px] rounded-lg border-2 border-black p-3 font-sans text-black shadow-none bg-white">
						{/* Header */}
						<div className="mb-3 flex items-start justify-between border-black border-b-2 pb-2">
							<div className="flex items-center gap-2">
								<div className="flex h-8 w-8 items-center justify-center rounded border border-black bg-black text-white">
									<Building2Icon className="h-5 w-5" />
								</div>
								<div>
									<h1 className="font-extrabold text-lg text-black tracking-tight leading-tight">
										EVALUNA LOGISTICS
									</h1>
									<p className="text-gray-600 text-[10px]">
										Warehouse Packing Slip
									</p>
								</div>
							</div>
							<div className="text-right">
								<p className="inline-flex items-center gap-1 rounded bg-black px-2 py-0.5 font-bold text-white text-[10px] uppercase tracking-wider">
									<PackageIcon className="h-3 w-3" />
									SLIP
								</p>
								<p className="mt-0.5 font-bold font-mono text-black text-[11px]">
									Ref: {printPackage.orderRef}
								</p>
							</div>
						</div>

						{/* Grid for details - Compact Thermal Format */}
						<div className="mb-3 grid grid-cols-1 gap-2 text-[11px]">
							{/* Ship To Box */}
							<div className="space-y-1.5 rounded border border-black/80 bg-gray-50/50 p-2">
								<p className="flex items-center gap-1 border-gray-300 border-b pb-1 font-bold text-black text-[10px] uppercase tracking-wide">
									<TruckIcon className="h-3 w-3 text-black" />
									SHIP TO / RECIPIENT
								</p>
								<div className="flex items-center gap-1.5">
									<UserIcon className="h-3 w-3 shrink-0 text-gray-700" />
									<span className="font-extrabold text-black text-xs">
										{printPackage.customerName || "Customer"}
									</span>
								</div>
								{printPackage.customerPhone && (
									<div className="flex items-center gap-1.5 font-medium text-gray-800">
										<PhoneIcon className="h-3 w-3 shrink-0 text-gray-700" />
										<span>{printPackage.customerPhone}</span>
									</div>
								)}
								<div className="flex items-start gap-1.5 text-gray-700 leading-snug">
									<MapPinIcon className="mt-0.5 h-3 w-3 shrink-0 text-gray-700" />
									<span>
										{printPackage.customerAddress ||
											"Standard Warehouse Delivery"}
									</span>
								</div>
								{printPackage.routeName && (
									<div className="flex items-center gap-1.5 border-gray-200 border-t pt-1 font-semibold text-gray-800">
										<RouteIcon className="h-3 w-3 shrink-0 text-gray-700" />
										<span>Route: {printPackage.routeName}</span>
									</div>
								)}
							</div>

							{/* Parcel Specs Box */}
							<div className="space-y-1 rounded border border-black/80 bg-gray-50/50 p-2 text-[11px]">
								<div className="flex items-center justify-between font-mono">
									<span className="text-gray-700">Pkg #:</span>
									<span className="font-bold text-black">
										{printPackage.number}
									</span>
								</div>
								<div className="flex items-center justify-between">
									<span className="text-gray-700">Weight & Size:</span>
									<span className="font-bold text-black">
										{printPackage.weight} kg • {printPackage.dimensions}
									</span>
								</div>
								<div className="flex items-center justify-between border-gray-200 border-t pt-0.5">
									<span className="text-gray-700">Date:</span>
									<span className="font-medium text-black">
										{new Date().toLocaleDateString()}
									</span>
								</div>
							</div>
						</div>

						{/* Barcode & Driver QR Code Section */}
						<div className="flex flex-col items-center justify-center border-black border-t pt-2">
							<div className="flex items-center justify-center gap-3 bg-white p-1">
								<div className="flex flex-col items-center">
									<svg ref={printSvgRef} className="my-0.5 max-w-[190px]" />
									<span className="font-bold font-mono text-[9px] text-gray-800">
										{printPackage.number}
									</span>
								</div>
								{qrCodeDataUrl && (
									<div className="flex flex-col items-center rounded border border-black bg-white p-1">
										<img
											src={qrCodeDataUrl}
											alt="QR Code"
											className="h-14 w-14 object-contain"
										/>
										<span className="font-bold font-mono text-[8px] text-black uppercase">
											SCAN QR
										</span>
									</div>
								)}
							</div>
							<p className="mt-1 font-semibold text-[9px] text-gray-600 text-center tracking-tight">
								PACKED & VERIFIED • EVALUNA LOGISTICS
							</p>
						</div>
					</div>
				)}
			</div>

			{/* Page Header */}
			<div className="flex w-full min-w-0 max-w-full flex-col justify-between gap-3 sm:flex-row sm:items-center sm:gap-4">
				<div className="flex min-w-0 flex-col gap-1">
					<h1 className="flex items-center gap-2 truncate font-bold text-xl sm:text-2xl text-foreground tracking-tight">
						<PackageIcon className="h-6 w-6 sm:h-7 sm:w-7 shrink-0 text-blue-600" />
						<span className="truncate">{t("pendingPackingQueue")}</span>
					</h1>
					<p className="line-clamp-2 sm:line-clamp-none text-muted-foreground text-xs sm:text-sm">
						{t("pendingPackingQueueSub")}
					</p>
				</div>
				<div className="flex shrink-0 items-center gap-2">
					<Button
						className="h-9 bg-emerald-600 font-semibold text-xs sm:text-sm text-white shadow-sm hover:bg-emerald-700"
						disabled={
							claimPackMutation.isPending ||
							!pendingList ||
							pendingList.length === 0
						}
						onClick={() => claimPackMutation.mutate()}
					>
						<ZapIcon className="mr-1.5 sm:mr-2 h-4 w-4" />
						{claimPackMutation.isPending
							? "Claiming Parcel..."
							: "Claim & Pack Next Parcel"}
					</Button>
				</div>
			</div>

			{/* Stats */}
			<StaggerList className="grid w-full min-w-0 max-w-full grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4" slow>
				<StaggerItem className="w-full min-w-0">
					<Card className="w-full min-w-0 border-blue-200 bg-blue-50 dark:border-blue-800 dark:bg-blue-950/20">
						<CardContent className="p-4">
							<div className="flex items-center justify-between">
								<div>
									<p className="font-medium text-blue-700 text-sm dark:text-blue-400">
										{t("totalPendingToPack")}
									</p>
									<p className="font-bold text-2xl sm:text-3xl text-blue-800 dark:text-blue-300">
										{pendingList?.length ?? 0}
									</p>
								</div>
								<ClockIcon className="h-8 w-8 text-blue-500" />
							</div>
						</CardContent>
					</Card>
				</StaggerItem>

				<StaggerItem className="w-full min-w-0">
					<Card className="w-full min-w-0 border-blue-200 bg-blue-50 dark:border-blue-800 dark:bg-blue-950/20">
						<CardContent className="p-4">
							<div className="flex items-center justify-between">
								<div>
									<p className="font-medium text-blue-700 text-sm dark:text-blue-400">
										{t("pickingVerified")}
									</p>
									<p className="font-bold text-2xl sm:text-3xl text-blue-800 dark:text-blue-300">
										{pendingList?.length ?? 0}
									</p>
								</div>
								<PackageIcon className="h-8 w-8 text-blue-500" />
							</div>
						</CardContent>
					</Card>
				</StaggerItem>

				<StaggerItem className="w-full min-w-0">
					<Card className="w-full min-w-0 border-green-200 bg-green-50 dark:border-green-800 dark:bg-green-950/20">
						<CardContent className="p-4">
							<div className="flex items-center justify-between">
								<div>
									<p className="font-medium text-green-700 text-sm dark:text-green-400">
										{t("stationStatus")}
									</p>
									<p className="font-bold text-green-800 text-xl sm:text-2xl dark:text-green-300">
										{tCommon("active")}
									</p>
								</div>
								<CheckCircle2Icon className="h-8 w-8 text-green-500" />
							</div>
						</CardContent>
					</Card>
				</StaggerItem>
			</StaggerList>

			{/* Main Table Card */}
			<Card className="w-full min-w-0 max-w-full overflow-hidden border-border/50 shadow-sm">
				<CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
					<div>
						<CardTitle className="flex items-center gap-2 text-lg">
							<BoxIcon className="h-5 w-5 text-blue-600" />
							{t("pendingPackQueue")}
						</CardTitle>
						<CardDescription>{t("ordersWaitingToPack")}</CardDescription>
					</div>

					<div className="relative w-full sm:w-64">
						<SearchIcon className="absolute top-2.5 left-2.5 h-4 w-4 text-muted-foreground" />
						<input
							type="text"
							placeholder={t("searchPicklistOrRef")}
							className="w-full rounded-md border border-input bg-background py-1.5 pr-3 pl-9 text-sm shadow-sm"
							value={searchQuery}
							onChange={(e) => setSearchQuery(e.target.value)}
						/>
					</div>
				</CardHeader>
				<CardContent>
					{isLoading ? (
						<div className="flex h-40 items-center justify-center gap-2 text-muted-foreground">
							<Loader2Icon className="h-5 w-5 animate-spin text-blue-600" />{" "}
							{t("loadingQueue")}
						</div>
					) : error ? (
						<div className="flex h-40 items-center justify-center text-destructive">
							{error.message || "Error loading pending queue"}
						</div>
					) : !filteredList || filteredList.length === 0 ? (
						<div className="flex h-40 flex-col items-center justify-center gap-2 text-muted-foreground">
							<CheckCircle2Icon className="h-10 w-10 text-green-500 opacity-30" />
							<p>{t("noOrdersWaitingToPack")}</p>
						</div>
					) : (
						<>
							{/* Mobile View: High-Contrast Packing Cards (Phone-First) */}
							<div className="space-y-3 sm:hidden">
								{filteredList.map((pl, idx) => (
									<div
										key={pl.id}
										className="rounded-xl border border-border bg-card p-3.5 shadow-xs transition-all hover:border-blue-300 dark:hover:border-blue-700"
									>
										<div className="flex items-center justify-between gap-2 mb-2">
											<div className="flex items-center gap-2">
												<span className="font-mono font-bold text-xs text-blue-600 bg-blue-50 px-2 py-0.5 rounded-md dark:bg-blue-950/60 dark:text-blue-300">
													#{idx + 1}
												</span>
												<span className="font-bold text-sm text-foreground">
													{pl.order_ref}
												</span>
											</div>
											<span className="rounded-full bg-yellow-100 px-2 py-0.5 font-bold text-[10px] text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400">
												{t("readyToPack")}
											</span>
										</div>

										<div className="text-xs text-muted-foreground font-mono mb-1.5">
											Picklist: {pl.id}
										</div>

										<div className="flex items-center gap-1.5 text-xs text-foreground font-semibold mb-2">
											<UserIcon className="h-3.5 w-3.5 shrink-0 text-blue-600" />
											<span>{pl.customerName || "Customer"}</span>
										</div>

										{pl.routeName && (
											<div className="mb-3 inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
												<MapPinIcon className="h-3 w-3" /> {pl.routeName}
											</div>
										)}

										<Button
											className="w-full min-h-[44px] bg-blue-600 text-white hover:bg-blue-700 font-semibold text-sm shadow-xs active:scale-[0.98]"
											onClick={() => setSelectedPickList(pl)}
										>
											<BoxIcon className="mr-1.5 h-4 w-4" />
											{t("packParcel")}
										</Button>
									</div>
								))}
							</div>

							{/* Desktop/Tablet Table View */}
							<div className="hidden sm:block overflow-x-auto">
								<Table>
									<TableHeader>
										<TableRow>
											<TableHead>Queue #</TableHead>
											<TableHead>Picklist Ref</TableHead>
											<TableHead>{t("orderRef")}</TableHead>
											<TableHead>Customer Name</TableHead>
											<TableHead>{t("assignedRoute")}</TableHead>
											<TableHead>{t("pickingCompletionTime")}</TableHead>
											<TableHead>{tCommon("status")}</TableHead>
											<TableHead className="text-right">
												{tCommon("actions")}
											</TableHead>
										</TableRow>
									</TableHeader>
									<TableBody>
										{filteredList.map((pl, idx) => (
											<TableRow key={pl.id} className="hover:bg-muted/50">
												<TableCell className="font-bold font-mono text-blue-600 text-xs dark:text-blue-400">
													#{idx + 1}
												</TableCell>
												<TableCell className="font-mono font-semibold text-xs">
													{pl.id}
												</TableCell>
												<TableCell className="font-semibold text-sm">
													{pl.order_ref}
												</TableCell>
												<TableCell className="font-medium text-foreground text-xs">
													<div className="flex items-center gap-1.5">
														<UserIcon className="h-3.5 w-3.5 shrink-0 text-blue-600" />
														<span className="font-semibold text-gray-900 dark:text-gray-100">
															{pl.customerName || "Customer"}
														</span>
													</div>
												</TableCell>
												<TableCell className="font-semibold text-blue-600 text-xs dark:text-blue-400">
													<div className="flex items-center gap-1">
														<MapPinIcon className="h-3 w-3" /> {pl.routeName}
													</div>
												</TableCell>
												<TableCell className="text-muted-foreground text-xs">
													{pl.completed_at}
												</TableCell>
												<TableCell>
													<span className="rounded-full bg-yellow-100 px-2.5 py-0.5 font-bold text-xs text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400">
														{t("readyToPack")}
													</span>
												</TableCell>
												<TableCell className="text-right">
													<Button
														size="sm"
														className="h-8 bg-blue-600 text-white hover:bg-blue-700"
														onClick={() => setSelectedPickList(pl)}
													>
														<BoxIcon className="mr-1 h-3.5 w-3.5" />{" "}
														{t("packParcel")}
													</Button>
												</TableCell>
											</TableRow>
										))}
									</TableBody>
								</Table>
							</div>
						</>
					)}
				</CardContent>
			</Card>

			{/* Double Verification Item Checklist & Pack Order Modal */}
			<PackVerificationModal
				open={!!selectedPickList}
				onOpenChange={(open) => !open && setSelectedPickList(null)}
				parcel={selectedPickList}
				isSubmitting={packMutation.isPending}
				onConfirmPack={handleConfirmPack}
			/>

			{/* Post-Print Handover & Completion Confirmation Modal */}
			{printPackage && (
				<Dialog
					open={!!printPackage}
					onOpenChange={(open) => !open && setPrintPackage(null)}
				>
					<DialogContent className="border-emerald-200 sm:max-w-[460px]">
						<DialogHeader>
							<DialogTitle className="flex items-center gap-2 text-emerald-700 text-lg">
								<CheckCircle2Icon className="h-6 w-6 text-emerald-600" />
								{t("packingLabelPrinted")}
							</DialogTitle>
							<DialogDescription className="text-muted-foreground text-xs">
								{t("packagePackedPrintedSub", { number: printPackage.number })}
							</DialogDescription>
						</DialogHeader>

						<div className="space-y-3 py-2 text-sm">
							<div className="space-y-2 rounded-xl border border-emerald-100 bg-emerald-50/60 p-3.5 text-xs">
								<div className="flex items-center justify-between border-emerald-200/50 border-b pb-2">
									<span className="font-semibold text-gray-700">
										{t("packageNumber")}:
									</span>
									<span className="font-bold font-mono text-emerald-800 text-sm">
										{printPackage.number}
									</span>
								</div>
								<div className="flex justify-between">
									<span className="text-gray-500">{t("orderRef")}:</span>
									<span className="font-semibold text-gray-900">
										{printPackage.orderRef}
									</span>
								</div>
								<div className="flex justify-between">
									<span className="text-gray-500">{tCommon("name")}:</span>
									<span className="font-medium text-gray-900">
										{printPackage.customerName}
									</span>
								</div>
								<div className="flex justify-between">
									<span className="text-gray-500">{t("assignedRoute")}:</span>
									<span className="flex items-center gap-1 font-semibold text-blue-700">
										<RouteIcon className="h-3.5 w-3.5 text-blue-600" />
										{printPackage.routeName || "Delivery Route"}
									</span>
								</div>
								<div className="mt-1 flex justify-between border-emerald-200/50 border-t pt-1.5">
									<span className="text-gray-500">{t("boxDimensions")}:</span>
									<span className="font-medium text-gray-800">
										{printPackage.weight} kg • {printPackage.dimensions}
									</span>
								</div>
							</div>

							<div className="flex items-center justify-between pt-2">
								<Button
									type="button"
									variant="outline"
									size="sm"
									className="border-gray-300 text-xs shadow-sm"
									onClick={() => window.print()}
								>
									<PrinterIcon className="mr-1.5 h-3.5 w-3.5 text-gray-600" />
									{t("reprintPackingSlip")}
								</Button>

								<Button
									type="button"
									size="sm"
									className="bg-emerald-600 font-semibold text-white text-xs shadow-sm hover:bg-emerald-700"
									onClick={() => {
										toast.success(
											`Package ${printPackage.number} confirmed & ready for loading!`,
										);
										setPrintPackage(null);
										refetch();
									}}
								>
									<CheckCircle2Icon className="mr-1.5 h-4 w-4" />
									{t("confirmTransferAndComplete")}
								</Button>
							</div>
						</div>
					</DialogContent>
				</Dialog>
			)}
		</PageTransition>
	);
}
