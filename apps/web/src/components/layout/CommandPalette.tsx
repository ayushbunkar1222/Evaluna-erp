"use client";

import { Button } from "@evaluna/ui/components/button";
import {
	CommandDialog,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
	CommandSeparator,
	CommandShortcut,
} from "@evaluna/ui/components/command";
import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";

export function CommandPalette() {
	const [open, setOpen] = React.useState(false);
	const router = useRouter();

	React.useEffect(() => {
		const down = (e: KeyboardEvent) => {
			if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
				e.preventDefault();
				setOpen((open) => !open);
			}
		};

		document.addEventListener("keydown", down);
		return () => document.removeEventListener("keydown", down);
	}, []);

	const runCommand = React.useCallback((command: () => unknown) => {
		setOpen(false);
		command();
	}, []);

	return (
		<>
			<Button
				variant="outline"
				className="relative h-8 w-8 justify-center p-0 text-muted-foreground text-sm sm:w-40 sm:justify-start sm:px-3 sm:pr-12 lg:w-56"
				onClick={() => setOpen(true)}
				title="Quick Jump (Ctrl+K)"
				aria-label="Quick Jump (Ctrl+K)"
			>
				<Search className="h-4 w-4 sm:mr-2 shrink-0" />
				<span className="hidden sm:inline-flex truncate">Quick jump...</span>
				<kbd className="pointer-events-none absolute top-1.5 right-1.5 hidden h-5 select-none items-center gap-0.5 rounded border bg-muted px-1.5 font-medium font-mono text-[10px] opacity-100 sm:flex">
					Ctrl+K
				</kbd>
			</Button>
			<CommandDialog open={open} onOpenChange={setOpen}>
				<CommandInput placeholder="Jump to any dashboard, POS, stock, orders..." />
				<CommandList>
					<CommandEmpty>No matching page found.</CommandEmpty>
					<CommandGroup heading="Sales & Billing">
						<CommandItem
							onSelect={() => runCommand(() => router.push("/sales/pos"))}
						>
							Sales Point of Sale (POS)
						</CommandItem>
						<CommandItem
							onSelect={() => runCommand(() => router.push("/sales/orders"))}
						>
							Sales Orders
						</CommandItem>
						<CommandItem
							onSelect={() => runCommand(() => router.push("/sales/customers"))}
						>
							Customers & Dues
						</CommandItem>
						<CommandItem
							onSelect={() => runCommand(() => router.push("/biller/pos"))}
						>
							Biller POS
						</CommandItem>
					</CommandGroup>
					<CommandSeparator />
					<CommandGroup heading="Warehouse & Delivery">
						<CommandItem
							onSelect={() =>
								runCommand(() => router.push("/dashboard/warehouse/stock"))
							}
						>
							Warehouse Stock
						</CommandItem>
						<CommandItem
							onSelect={() =>
								runCommand(() => router.push("/dashboard/warehouse/receiving"))
							}
						>
							Warehouse Receiving
						</CommandItem>
						<CommandItem
							onSelect={() => runCommand(() => router.push("/picker"))}
						>
							Picker Dashboard
						</CommandItem>
						<CommandItem
							onSelect={() => runCommand(() => router.push("/packer"))}
						>
							Packer Dashboard
						</CommandItem>
						<CommandItem
							onSelect={() => runCommand(() => router.push("/driver/delivery"))}
						>
							Driver Delivery
						</CommandItem>
					</CommandGroup>
					<CommandSeparator />
					<CommandGroup heading="Management & Finance">
						<CommandItem
							onSelect={() => runCommand(() => router.push("/manager"))}
						>
							Manager Dashboard
						</CommandItem>
						<CommandItem
							onSelect={() => runCommand(() => router.push("/finance"))}
						>
							Finance Dashboard
						</CommandItem>
						<CommandItem
							onSelect={() => runCommand(() => router.push("/hr"))}
						>
							HR & Payroll
						</CommandItem>
						<CommandItem
							onSelect={() => runCommand(() => router.push("/admin"))}
						>
							Admin Dashboard
						</CommandItem>
					</CommandGroup>
					<CommandSeparator />
					<CommandGroup heading="Account">
						<CommandItem
							onSelect={() => runCommand(() => router.push("/profile"))}
						>
							Profile
							<CommandShortcut>Ctrl+P</CommandShortcut>
						</CommandItem>
						<CommandItem
							onSelect={() => runCommand(() => router.push("/settings"))}
						>
							Settings
							<CommandShortcut>Ctrl+S</CommandShortcut>
						</CommandItem>
					</CommandGroup>
				</CommandList>
			</CommandDialog>
		</>
	);
}
