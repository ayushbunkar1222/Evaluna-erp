"use client";

import { Button } from "@evaluna/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@evaluna/ui/components/dialog";
import { Label } from "@evaluna/ui/components/label";
import { Textarea } from "@evaluna/ui/components/textarea";
import { Printer, Tag } from "lucide-react";
import QRCode from "qrcode";
import { useMemo, useState } from "react";
import { toast } from "sonner";

interface BinStickerPrintModalProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

export function BinStickerPrintModal({
	open,
	onOpenChange,
}: BinStickerPrintModalProps) {
	const [codesText, setCodesText] = useState(
		"A1-R1-B1\nA1-R1-B2\nA1-R1-B3\nA1-R2-B1",
	);
	const [stickerSize, setStickerSize] = useState<"thermal50" | "a4grid">(
		"thermal50",
	);

	const parsedCodes = useMemo(() => {
		return codesText
			.split(/[\n,]+/)
			.map((s) => s.trim().toUpperCase())
			.filter(Boolean)
			.slice(0, 60);
	}, [codesText]);

	const handlePrint = async () => {
		if (parsedCodes.length === 0) {
			toast.error("Enter at least one rack/bin code");
			return;
		}
		const printWin = window.open("", "_blank", "width=700,height=800");
		if (!printWin) {
			toast.error("Please allow popups to print bin stickers");
			return;
		}

		const itemsWithQr = await Promise.all(
			parsedCodes.map(async (code) => {
				const qr = await QRCode.toDataURL(code, { width: 120, margin: 1 });
				return { code, qr };
			}),
		);

		const style =
			stickerSize === "thermal50"
				? `
			@page { size: 50mm 25mm; margin: 0; }
			body { margin: 0; padding: 0; font-family: Arial, sans-serif; }
			.sticker {
				width: 50mm; height: 25mm; box-sizing: border-box;
				padding: 2mm; display: flex; align-items: center; justify-content: space-between;
				page-break-after: always; border-bottom: 1px dashed #ccc;
			}
			.code { font-size: 13px; font-weight: 900; letter-spacing: 0.5px; }
			.sub { font-size: 8px; color: #555; margin-top: 2px; }
			img { width: 19mm; height: 19mm; }
		`
				: `
			@page { size: A4 portrait; margin: 10mm; }
			body { margin: 0; font-family: Arial, sans-serif; }
			.grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6mm; }
			.sticker {
				border: 1px dashed #999; border-radius: 4px; padding: 4mm;
				display: flex; align-items: center; justify-content: space-between;
				page-break-inside: avoid;
			}
			.code { font-size: 15px; font-weight: 900; }
			.sub { font-size: 9px; color: #555; margin-top: 2px; }
			img { width: 18mm; height: 18mm; }
		`;

		const htmlBody = itemsWithQr
			.map(
				(it) => `
				<div class="sticker">
					<div>
						<div class="code">${it.code}</div>
						<div class="sub">EVALUNA BIN</div>
					</div>
					<img src="${it.qr}" alt="${it.code}" />
				</div>
			`,
			)
			.join("");

		printWin.document.write(`
			<html>
				<head>
					<title>Bin Stickers (${itemsWithQr.length})</title>
					<style>${style}</style>
				</head>
				<body>
					${stickerSize === "a4grid" ? `<div class="grid">${htmlBody}</div>` : htmlBody}
					<script>
						window.onload = function() {
							setTimeout(function() { window.print(); window.close(); }, 250);
						};
					</script>
				</body>
			</html>
		`);
		printWin.document.close();
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2 text-base">
						<Tag className="h-4 w-4 text-indigo-600" />
						Print Warehouse Bin / Rack Stickers
					</DialogTitle>
					<DialogDescription className="text-xs">
						Enter bin or rack codes (one per line or comma-separated) to print thermal or A4 labels.
					</DialogDescription>
				</DialogHeader>

				<div className="space-y-3 py-1">
					<div className="space-y-1.5">
						<Label className="text-xs font-semibold">
							Bin / Rack Codes ({parsedCodes.length} ready)
						</Label>
						<Textarea
							rows={5}
							value={codesText}
							onChange={(e) => setCodesText(e.target.value)}
							placeholder="A1-R1-B1&#10;A1-R1-B2"
							className="font-mono text-xs"
						/>
					</div>

					<div className="flex items-center gap-2">
						<Button
							type="button"
							size="sm"
							variant={stickerSize === "thermal50" ? "default" : "outline"}
							onClick={() => setStickerSize("thermal50")}
							className="flex-1 text-xs"
						>
							50×25mm Thermal
						</Button>
						<Button
							type="button"
							size="sm"
							variant={stickerSize === "a4grid" ? "default" : "outline"}
							onClick={() => setStickerSize("a4grid")}
							className="flex-1 text-xs"
						>
							A4 Sheet Grid
						</Button>
					</div>
				</div>

				<DialogFooter>
					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={() => onOpenChange(false)}
					>
						Close
					</Button>
					<Button
						type="button"
						size="sm"
						onClick={handlePrint}
						className="gap-1.5 bg-indigo-600 text-white hover:bg-indigo-700"
					>
						<Printer className="h-3.5 w-3.5" />
						Print {parsedCodes.length} Sticker(s)
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
