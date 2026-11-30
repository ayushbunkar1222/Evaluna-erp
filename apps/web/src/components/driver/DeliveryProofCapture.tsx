"use client";

import { Button } from "@evaluna/ui/components/button";
import { Camera, PenTool, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

interface DeliveryProofCaptureProps {
	value: string | null;
	onChange: (dataUrl: string | null) => void;
	locale?: string;
}

export function DeliveryProofCapture({
	value,
	onChange,
	locale = "en",
}: DeliveryProofCaptureProps) {
	const [mode, setMode] = useState<"none" | "signature">("none");
	const canvasRef = useRef<HTMLCanvasElement | null>(null);
	const fileInputRef = useRef<HTMLInputElement | null>(null);
	const drawingRef = useRef(false);

	useEffect(() => {
		if (mode !== "signature" || !canvasRef.current) return;
		const canvas = canvasRef.current;
		const ctx = canvas.getContext("2d");
		if (ctx) {
			ctx.fillStyle = "#ffffff";
			ctx.fillRect(0, 0, canvas.width, canvas.height);
			ctx.strokeStyle = "#111827";
			ctx.lineWidth = 2.2;
			ctx.lineCap = "round";
		}
	}, [mode]);

	const getPos = (e: React.MouseEvent | React.TouchEvent) => {
		const canvas = canvasRef.current;
		if (!canvas) return { x: 0, y: 0 };
		const rect = canvas.getBoundingClientRect();
		const clientX =
			"touches" in e ? e.touches[0]?.clientX ?? 0 : (e as React.MouseEvent).clientX;
		const clientY =
			"touches" in e ? e.touches[0]?.clientY ?? 0 : (e as React.MouseEvent).clientY;
		return {
			x: ((clientX - rect.left) / rect.width) * canvas.width,
			y: ((clientY - rect.top) / rect.height) * canvas.height,
		};
	};

	const startDraw = (e: React.MouseEvent | React.TouchEvent) => {
		drawingRef.current = true;
		const ctx = canvasRef.current?.getContext("2d");
		if (!ctx) return;
		const { x, y } = getPos(e);
		ctx.beginPath();
		ctx.moveTo(x, y);
	};

	const draw = (e: React.MouseEvent | React.TouchEvent) => {
		if (!drawingRef.current) return;
		const ctx = canvasRef.current?.getContext("2d");
		if (!ctx) return;
		const { x, y } = getPos(e);
		ctx.lineTo(x, y);
		ctx.stroke();
	};

	const endDraw = () => {
		drawingRef.current = false;
	};

	const saveSignature = () => {
		if (!canvasRef.current) return;
		const dataUrl = canvasRef.current.toDataURL("image/jpeg", 0.55);
		onChange(dataUrl);
		setMode("none");
		toast.success(locale === "hi" ? "हस्ताक्षर सहेजा गया" : "Signature captured");
	};

	const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		if (!file) return;
		try {
			const img = new Image();
			const reader = new FileReader();
			reader.onload = () => {
				img.onload = () => {
					const maxDim = 420;
					let w = img.width;
					let h = img.height;
					if (w > maxDim || h > maxDim) {
						if (w > h) {
							h = Math.round((h * maxDim) / w);
							w = maxDim;
						} else {
							w = Math.round((w * maxDim) / h);
							h = maxDim;
						}
					}
					const canvas = document.createElement("canvas");
					canvas.width = w;
					canvas.height = h;
					const ctx = canvas.getContext("2d");
					if (!ctx) return;
					ctx.drawImage(img, 0, 0, w, h);
					const compressed = canvas.toDataURL("image/jpeg", 0.5);
					onChange(compressed);
					const kb = Math.round((compressed.length * 0.75) / 1024);
					toast.success(
						locale === "hi"
							? `फोटो संलग्न (~${kb} KB)`
							: `Proof photo attached (~${kb} KB)`,
					);
				};
				img.src = String(reader.result);
			};
			reader.readAsDataURL(file);
		} catch {
			toast.error("Could not process photo");
		} finally {
			e.target.value = "";
		}
	};

	return (
		<div className="rounded-lg border border-dashed border-slate-300 bg-muted/20 p-2.5 space-y-2 dark:border-slate-700">
			<div className="flex items-center justify-between gap-2">
				<span className="text-[11px] font-semibold text-muted-foreground">
					{locale === "hi"
						? "डिलीवरी प्रमाण (वैकल्पिक फोटो / हस्ताक्षर)"
						: "Delivery Proof (Optional Photo / Signature)"}
				</span>
				<div className="flex items-center gap-1.5">
					<Button
						type="button"
						variant="outline"
						size="sm"
						className="h-7 px-2 text-[11px]"
						onClick={() => setMode(mode === "signature" ? "none" : "signature")}
					>
						<PenTool className="mr-1 h-3 w-3 text-blue-600" />
						{locale === "hi" ? "हस्ताक्षर" : "Sign"}
					</Button>
					<Button
						type="button"
						variant="outline"
						size="sm"
						className="h-7 px-2 text-[11px]"
						onClick={() => fileInputRef.current?.click()}
					>
						<Camera className="mr-1 h-3 w-3 text-emerald-600" />
						{locale === "hi" ? "फोटो" : "Photo"}
					</Button>
					<input
						ref={fileInputRef}
						type="file"
						accept="image/*"
						capture="environment"
						className="hidden"
						onChange={handlePhotoSelect}
					/>
				</div>
			</div>

			{mode === "signature" && (
				<div className="space-y-2 rounded-md border bg-white p-2 dark:bg-slate-900">
					<canvas
						ref={canvasRef}
						width={320}
						height={110}
						className="w-full touch-none rounded border border-slate-200 bg-white cursor-crosshair"
						onMouseDown={startDraw}
						onMouseMove={draw}
						onMouseUp={endDraw}
						onMouseLeave={endDraw}
						onTouchStart={startDraw}
						onTouchMove={draw}
						onTouchEnd={endDraw}
					/>
					<div className="flex justify-end gap-2">
						<Button
							type="button"
							variant="ghost"
							size="sm"
							className="h-7 text-xs"
							onClick={() => setMode("none")}
						>
							Cancel
						</Button>
						<Button
							type="button"
							size="sm"
							className="h-7 text-xs"
							onClick={saveSignature}
						>
							Save Signature
						</Button>
					</div>
				</div>
			)}

			{value && (
				<div className="flex items-center justify-between gap-2 rounded-md border bg-background p-1.5">
					<img
						src={value}
						alt="Delivery proof"
						className="h-12 w-20 rounded object-cover border"
					/>
					<span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
						✓ {locale === "hi" ? "प्रमाण संलग्न" : "Proof attached"} (~
						{Math.round((value.length * 0.75) / 1024)} KB)
					</span>
					<Button
						type="button"
						variant="ghost"
						size="icon"
						className="h-7 w-7 text-red-500"
						onClick={() => onChange(null)}
						aria-label="Remove proof"
					>
						<Trash2 className="h-3.5 w-3.5" />
					</Button>
				</div>
			)}
		</div>
	);
}
