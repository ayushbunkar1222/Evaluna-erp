"use client";

import { Badge } from "@evaluna/ui/components/badge";
import { cn } from "@evaluna/ui/lib/utils";
import { ChevronDown, ChevronRight, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";

/**
 * Mobile-First Dashboard Primitives
 * Reusable compact components designed specifically for 320px-430px viewports
 * with >=44px touch targets, 2-column grids, and zero horizontal overflow.
 */

export function MobileHeader({
	title,
	subtitle,
	badge,
	icon: Icon,
	actions,
	className,
}: {
	title: string;
	subtitle?: string;
	badge?: string;
	icon?: LucideIcon;
	actions?: ReactNode;
	className?: string;
}) {
	return (
		<div
			className={cn(
				"flex w-full min-w-0 max-w-full items-center justify-between gap-2 overflow-hidden rounded-xl border border-border/60 bg-card/90 px-2.5 py-2.5 shadow-2xs",
				className,
			)}
		>
			<div className="flex min-w-0 flex-1 items-center gap-2">
				{Icon && (
					<div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
						<Icon className="h-4 w-4" />
					</div>
				)}
				<div className="min-w-0">
					<div className="flex items-center gap-1.5">
						<h1 className="truncate font-bold text-foreground text-base leading-tight">
							{title}
						</h1>
						{badge && (
							<Badge
								variant="secondary"
								className="shrink-0 px-1.5 py-0 text-[10px] font-semibold"
							>
								{badge}
							</Badge>
						)}
					</div>
					{subtitle && (
						<p className="truncate text-muted-foreground text-[11px] leading-tight mt-0.5">
							{subtitle}
						</p>
					)}
				</div>
			</div>
			{actions && (
				<div className="flex shrink-0 items-center gap-1.5">{actions}</div>
			)}
		</div>
	);
}

export function MobileSection({
	title,
	actionLabel,
	actionHref,
	onAction,
	rightContent,
	children,
	className,
}: {
	title: string;
	actionLabel?: string;
	actionHref?: string;
	onAction?: () => void;
	rightContent?: ReactNode;
	children: ReactNode;
	className?: string;
}) {
	return (
		<section className={cn("w-full min-w-0 max-w-full space-y-2", className)}>
			<div className="flex items-center justify-between px-0.5">
				<h2 className="font-semibold text-muted-foreground text-xs uppercase tracking-wider">
					{title}
				</h2>
				{rightContent}
				{actionLabel && actionHref && (
					<Link
						href={actionHref}
						className="inline-flex min-h-[32px] items-center gap-0.5 font-semibold text-primary text-xs hover:underline"
					>
						{actionLabel}
						<ChevronRight className="h-3.5 w-3.5" />
					</Link>
				)}
				{actionLabel && onAction && !actionHref && (
					<button
						type="button"
						onClick={onAction}
						className="inline-flex min-h-[32px] items-center gap-0.5 font-semibold text-primary text-xs hover:underline"
					>
						{actionLabel}
						<ChevronRight className="h-3.5 w-3.5" />
					</button>
				)}
			</div>
			{children}
		</section>
	);
}

export function MobileMetricGrid({
	children,
	cols = 2,
	className,
}: {
	children: ReactNode;
	cols?: 2 | 3;
	className?: string;
}) {
	return (
		<div
			className={cn(
				"grid w-full min-w-0 max-w-full gap-2",
				cols === 3 ? "grid-cols-3" : "grid-cols-2",
				className,
			)}
		>
			{children}
		</div>
	);
}

export function MobileMetricTile({
	label,
	value,
	subtext,
	icon: Icon,
	tone = "default",
	href,
	onClick,
}: {
	label: string;
	value: string | number;
	subtext?: string;
	icon?: LucideIcon;
	tone?: "default" | "blue" | "emerald" | "amber" | "rose" | "purple" | "cyan";
	href?: string;
	onClick?: () => void;
}) {
	const toneMap: Record<string, string> = {
		default: "bg-primary/10 text-primary",
		blue: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
		emerald: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
		amber: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
		rose: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
		purple: "bg-purple-500/10 text-purple-600 dark:text-purple-400",
		cyan: "bg-cyan-500/10 text-cyan-600 dark:text-cyan-400",
	};

	const inner = (
		<div className="flex min-h-[68px] flex-col justify-between rounded-xl border border-border/60 bg-card/90 p-2.5 shadow-2xs transition-transform active:scale-[0.98]">
			<div className="flex items-center justify-between gap-1.5">
				<span className="truncate font-medium text-[11px] text-muted-foreground">
					{label}
				</span>
				{Icon && (
					<span
						className={cn(
							"flex h-6 w-6 shrink-0 items-center justify-center rounded-md",
							toneMap[tone] || toneMap.default,
						)}
					>
						<Icon className="h-3.5 w-3.5" />
					</span>
				)}
			</div>
			<div className="mt-1">
				<div className="truncate font-bold text-foreground text-base leading-tight tabular-nums">
					{value}
				</div>
				{subtext && (
					<div className="truncate text-[10px] text-muted-foreground mt-0.5">
						{subtext}
					</div>
				)}
			</div>
		</div>
	);

	if (href) {
		return (
			<Link href={href} className="block min-w-0">
				{inner}
			</Link>
		);
	}
	if (onClick) {
		return (
			<button
				type="button"
				onClick={onClick}
				className="block w-full min-w-0 text-left"
			>
				{inner}
			</button>
		);
	}
	return <div className="min-w-0">{inner}</div>;
}

export function MobileQuickActionGrid({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	return (
		<div className={cn("grid w-full min-w-0 max-w-full grid-cols-2 gap-2", className)}>
			{children}
		</div>
	);
}

export function MobileQuickAction({
	label,
	description,
	icon: Icon,
	tone = "default",
	href,
	onClick,
	badge,
}: {
	label: string;
	description?: string;
	icon: LucideIcon;
	tone?: "default" | "blue" | "emerald" | "amber" | "rose" | "purple" | "cyan";
	href?: string;
	onClick?: () => void;
	badge?: string | number;
}) {
	const toneMap: Record<string, string> = {
		default: "bg-primary/10 text-primary",
		blue: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
		emerald: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
		amber: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
		rose: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
		purple: "bg-purple-500/10 text-purple-600 dark:text-purple-400",
		cyan: "bg-cyan-500/10 text-cyan-600 dark:text-cyan-400",
	};

	const inner = (
		<div className="relative flex min-h-[56px] items-center gap-2.5 rounded-xl border border-border/60 bg-card/90 px-2.5 py-2 shadow-2xs transition-transform active:scale-[0.98]">
			<div
				className={cn(
					"flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
					toneMap[tone] || toneMap.default,
				)}
			>
				<Icon className="h-4 w-4" />
			</div>
			<div className="min-w-0 flex-1">
				<div className="truncate font-semibold text-foreground text-xs leading-tight">
					{label}
				</div>
				{description && (
					<div className="truncate text-[10px] text-muted-foreground leading-tight mt-0.5">
						{description}
					</div>
				)}
			</div>
			{badge !== undefined && badge !== null && badge !== 0 && (
				<span className="flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-primary/15 px-1.5 font-bold text-[10px] text-primary">
					{badge}
				</span>
			)}
		</div>
	);

	if (href) {
		return (
			<Link href={href} className="block min-w-0">
				{inner}
			</Link>
		);
	}
	return (
		<button
			type="button"
			onClick={onClick}
			className="block w-full min-w-0 text-left"
		>
			{inner}
		</button>
	);
}

export function MobileCompactList({
	children,
	emptyText = "No items found",
	className,
}: {
	children: ReactNode;
	emptyText?: string;
	className?: string;
}) {
	const hasChildren = Array.isArray(children) ? children.length > 0 : Boolean(children);
	return (
		<div
			className={cn(
				"w-full min-w-0 max-w-full divide-y divide-border/50 overflow-hidden rounded-xl border border-border/60 bg-card/90 shadow-2xs",
				className,
			)}
		>
			{hasChildren ? (
				children
			) : (
				<div className="px-3 py-5 text-center text-muted-foreground text-xs">
					{emptyText}
				</div>
			)}
		</div>
	);
}

export function MobileListRow({
	title,
	subtitle,
	rightPrimary,
	rightSecondary,
	badge,
	icon: Icon,
	href,
	onClick,
	actions,
}: {
	title: string;
	subtitle?: string;
	rightPrimary?: string;
	rightSecondary?: string;
	badge?: ReactNode;
	icon?: LucideIcon;
	href?: string;
	onClick?: () => void;
	actions?: ReactNode;
}) {
	const content = (
		<div className="flex min-h-[48px] items-center justify-between gap-2.5 px-3 py-2">
			<div className="flex min-w-0 flex-1 items-center gap-2.5">
				{Icon && (
					<div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted/60 text-muted-foreground">
						<Icon className="h-4 w-4" />
					</div>
				)}
				<div className="min-w-0 flex-1">
					<div className="flex items-center gap-1.5">
						<span className="truncate font-medium text-foreground text-xs">
							{title}
						</span>
						{badge}
					</div>
					{subtitle && (
						<p className="truncate text-[11px] text-muted-foreground mt-0.5">
							{subtitle}
						</p>
					)}
				</div>
			</div>
			{(rightPrimary || rightSecondary || actions) && (
				<div className="flex shrink-0 items-center gap-2 text-right">
					{(rightPrimary || rightSecondary) && (
						<div>
							{rightPrimary && (
								<div className="font-semibold text-foreground text-xs tabular-nums">
									{rightPrimary}
								</div>
							)}
							{rightSecondary && (
								<div className="text-[10px] text-muted-foreground">
									{rightSecondary}
								</div>
							)}
						</div>
					)}
					{actions}
				</div>
			)}
		</div>
	);

	if (href) {
		return (
			<Link href={href} className="block transition-colors active:bg-muted/40">
				{content}
			</Link>
		);
	}
	if (onClick) {
		return (
			<button
				type="button"
				onClick={onClick}
				className="block w-full text-left transition-colors active:bg-muted/40"
			>
				{content}
			</button>
		);
	}
	return content;
}

export function MobileCollapsibleSection({
	title,
	badge,
	defaultOpen = false,
	children,
}: {
	title: string;
	badge?: string | number;
	defaultOpen?: boolean;
	children: ReactNode;
}) {
	const [open, setOpen] = useState(defaultOpen);
	return (
		<div className="overflow-hidden rounded-xl border border-border/60 bg-card/90 shadow-2xs">
			<button
				type="button"
				onClick={() => setOpen((v) => !v)}
				className="flex min-h-[44px] w-full items-center justify-between px-3 py-2 text-left transition-colors active:bg-muted/40"
			>
				<div className="flex items-center gap-2">
					<span className="font-semibold text-foreground text-xs uppercase tracking-wider">
						{title}
					</span>
					{badge !== undefined && badge !== null && (
						<Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
							{badge}
						</Badge>
					)}
				</div>
				<ChevronDown
					className={cn(
						"h-4 w-4 text-muted-foreground transition-transform duration-200",
						open && "rotate-180",
					)}
				/>
			</button>
			{open && (
				<div className="border-t border-border/50 p-2.5">{children}</div>
			)}
		</div>
	);
}
