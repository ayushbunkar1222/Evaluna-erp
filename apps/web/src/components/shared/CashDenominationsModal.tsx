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
import { Input } from "@evaluna/ui/components/input";
import { Banknote, RotateCcw } from "lucide-react";
import { useMemo, useState } from "react";

interface CashDenominationsModalProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onApply?: (totalCash: number) => void;
	expectedAmount?: number;
	title?: string;
}

const DENOMINATIONS = [500, 200, 100, 50, 20, 10, 5] as const;

export function CashDenominationsModal({
	open,
	onOpenChange,
	onApply,
	expectedAmount,
	title = "Cash Notes Counter",
}: CashDenominationsModalProps) {
	const [counts, setCounts] = useState<Record<number, string>>({});
	const [coinsAmount, setCoinsAmount] = useState<string>("");

	const totalCash = useMemo(() => {
		const notesSum = DENOMINATIONS.reduce((sum, denom) => {
			const qty = Number.parseInt(counts[denom] || "0", 10) || 0;
			return sum + denom * Math.max(0, qty);
		}, 0);
		const coins = Number.parseFloat(coinsAmount || "0") || 0;
		return Math.max(0, notesSum + Math.max(0, coins));
	}, [counts, coinsAmount]);

	const diff =
		expectedAmount !== undefined ? totalCash - expectedAmount : undefined;

	const handleReset = () => {
		setCounts({});
		setCoinsAmount("");
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2 text-base">
						<Banknote className="h-5 w-5 text-emerald-600" />
						{title}
					</DialogTitle>
					<DialogDescription className="text-xs">
						Enter note quantities to count physical cash accurately.
					</DialogDescription>
				</DialogHeader>

				<div className="space-y-2 py-1">
					<div className="grid grid-cols-2 gap-2">
						{DENOMINATIONS.map((denom) => {
							const qty = Number.parseInt(counts[denom] || "0", 10) || 0;
							const rowTotal = denom * Math.max(0, qty);
							return (
								<div
									key={denom}
									className="flex items-center justify-between gap-2 rounded-lg border bg-muted/20 px-2.5 py-1.5"
								>
									<span className="font-mono text-xs font-bold text-foreground w-11 shrink-0">
										₹{denom}
									</span>
									<span className="text-xs text-muted-foreground">×</span>
									<Input
										type="number"
										min="0"
										inputMode="numeric"
										placeholder="0"
										value={counts[denom] || ""}
										onChange={(e) =>
											setCounts((prev) => ({
												...prev,
												[denom]: e.target.value,
											}))
										}
										className="h-8 w-16 px-2 text-center font-mono text-xs"
									/>
									<span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 w-16 text-right truncate">
										₹{rowTotal.toLocaleString("en-IN")}
									</span>
								</div>
							);
						})}

						<div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/20 px-2.5 py-1.5">
							<span className="text-xs font-bold text-foreground shrink-0">
								Coins (₹)
							</span>
							<Input
								type="number"
								min="0"
								step="any"
								inputMode="decimal"
								placeholder="0"
								value={coinsAmount}
								onChange={(e) => setCoinsAmount(e.target.value)}
								className="h-8 w-24 px-2 text-right font-mono text-xs"
							/>
						</div>
					</div>

					<div className="mt-2 rounded-lg border border-emerald-500/30 bg-emerald-50/70 p-3 dark:bg-emerald-950/30">
						<div className="flex items-center justify-between">
							<span className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
								Counted Total Cash:
							</span>
							<span className="font-mono text-lg font-extrabold text-emerald-700 dark:text-emerald-300">
								₹{totalCash.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
							</span>
						</div>
						{diff !== undefined && (
							<div className="mt-1 flex items-center justify-between text-xs border-t border-emerald-500/20 pt-1">
								<span className="text-muted-foreground">
									Expected: ₹{expectedAmount?.toFixed(2)}
								</span>
								<span
									className={`font-mono font-bold ${
										Math.abs(diff) < 0.01
											? "text-emerald-600"
											: diff > 0
												? "text-blue-600"
												: "text-red-600"
									}`}
								>
									{Math.abs(diff) < 0.01
										? "Exact Match ✓"
										: diff > 0
											? `+₹${diff.toFixed(2)} Extra`
											: `-₹${Math.abs(diff).toFixed(2)} Short`}
								</span>
							</div>
						)}
					</div>
				</div>

				<DialogFooter className="flex-row justify-between gap-2 sm:justify-between">
					<Button
						type="button"
						variant="ghost"
						size="sm"
						onClick={handleReset}
						className="gap-1.5 text-xs"
					>
						<RotateCcw className="h-3.5 w-3.5" />
						Reset
					</Button>
					<div className="flex gap-2">
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={() => onOpenChange(false)}
						>
							Close
						</Button>
						{onApply && (
							<Button
								type="button"
								size="sm"
								className="bg-emerald-600 text-white hover:bg-emerald-700"
								onClick={() => {
									onApply(totalCash);
									onOpenChange(false);
								}}
							>
								Apply ₹{totalCash.toLocaleString("en-IN")}
							</Button>
						)}
					</div>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
