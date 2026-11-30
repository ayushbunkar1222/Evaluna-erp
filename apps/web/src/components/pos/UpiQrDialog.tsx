"use client";

import { Button } from "@evaluna/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@evaluna/ui/components/dialog";
import { Input } from "@evaluna/ui/components/input";
import { Label } from "@evaluna/ui/components/label";
import { QrCode } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { toast } from "sonner";

interface UpiQrDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	amount: number;
	orderRef?: string;
	customerName?: string;
}

const STORAGE_KEY = "evaluna_merchant_upi_id";

export function UpiQrDialog({
	open,
	onOpenChange,
	amount,
	orderRef = "Order Payment",
	customerName,
}: UpiQrDialogProps) {
	const [upiId, setUpiId] = useState<string>("");
	const [editingUpi, setEditingUpi] = useState(false);
	const [tempUpi, setTempUpi] = useState("");
	const [qrUrl, setQrUrl] = useState<string>("");

	useEffect(() => {
		if (typeof window === "undefined") return;
		const saved =
			localStorage.getItem(STORAGE_KEY) ||
			process.env.NEXT_PUBLIC_UPI_ID ||
			"";
		setUpiId(saved);
		setTempUpi(saved);
		setEditingUpi(false);
	}, [open]);

	useEffect(() => {
		if (!open || !upiId.trim() || amount <= 0) {
			setQrUrl("");
			return;
		}
		const uri = `upi://pay?pa=${encodeURIComponent(upiId.trim())}&pn=${encodeURIComponent("Evaluna")}&am=${amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(orderRef)}`;
		QRCode.toDataURL(uri, { width: 240, margin: 2 })
			.then((url) => setQrUrl(url))
			.catch(() => setQrUrl(""));
	}, [open, upiId, amount, orderRef]);

	const handleSaveUpi = () => {
		const cleaned = tempUpi.trim();
		if (!cleaned.includes("@")) {
			toast.error("Please enter a valid UPI ID (e.g. store@upi)");
			return;
		}
		localStorage.setItem(STORAGE_KEY, cleaned);
		setUpiId(cleaned);
		setEditingUpi(false);
		toast.success("UPI ID saved for QR payments");
	};

	const handleClearUpi = () => {
		localStorage.removeItem(STORAGE_KEY);
		setUpiId("");
		setTempUpi("");
		setEditingUpi(false);
		toast.success("Switched to default store UPI QR");
	};

	const activeQrSrc = upiId && qrUrl ? qrUrl : "/upi-qr.png";

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-sm">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2 text-base">
						<QrCode className="h-5 w-5 text-blue-600" />
						Scan & Pay via UPI (Optional)
					</DialogTitle>
					<DialogDescription className="text-xs">
						{customerName ? `${customerName} • ` : ""}
						{orderRef}
					</DialogDescription>
				</DialogHeader>

				<div className="flex flex-col items-center gap-3 py-2">
					<div className="rounded-lg bg-emerald-50 px-4 py-2 text-center dark:bg-emerald-950/40">
						<div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
							Amount to Collect
						</div>
						<div className="font-mono text-2xl font-extrabold text-emerald-700 dark:text-emerald-300">
							₹{Math.max(0, Number(amount || 0)).toFixed(2)}
						</div>
					</div>

					{editingUpi ? (
						<div className="w-full space-y-2 rounded-lg border p-3 bg-muted/30">
							<Label htmlFor="merchant-upi-id" className="text-xs font-semibold">
								Custom Merchant UPI ID (saved on this device)
							</Label>
							<div className="flex gap-2">
								<Input
									id="merchant-upi-id"
									placeholder="e.g. evaluna@okicici"
									value={tempUpi}
									onChange={(e) => setTempUpi(e.target.value)}
									className="h-9 text-xs"
								/>
								<Button type="button" size="sm" onClick={handleSaveUpi}>
									Save
								</Button>
							</div>
							<div className="flex items-center justify-between pt-1">
								<button
									type="button"
									onClick={handleClearUpi}
									className="text-[11px] text-blue-600 underline hover:text-blue-700"
								>
									Use Default Store QR
								</button>
								<button
									type="button"
									onClick={() => setEditingUpi(false)}
									className="text-[11px] text-muted-foreground underline hover:text-foreground"
								>
									Cancel
								</button>
							</div>
						</div>
					) : (
						<>
							<div className="rounded-xl border bg-white p-3 shadow-xs">
								<img
									src={activeQrSrc}
									alt="UPI Payment QR Code"
									className="h-52 w-52 object-contain"
								/>
							</div>
							<div className="flex items-center gap-2 text-xs text-muted-foreground">
								<span className="font-mono">
									{upiId ? upiId : "PhonePe / UPI Store QR"}
								</span>
								<button
									type="button"
									onClick={() => setEditingUpi(true)}
									className="text-blue-600 underline hover:text-blue-700"
								>
									{upiId ? "Change" : "Use Custom UPI"}
								</button>
							</div>
						</>
					)}
				</div>
			</DialogContent>
		</Dialog>
	);
}
