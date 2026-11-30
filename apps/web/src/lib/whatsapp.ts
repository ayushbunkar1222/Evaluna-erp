export function generateOrderWhatsAppLink(
	order: any,
	branch: any,
	customerPhone: string,
) {
	// Simple WhatsApp order summary logic
	let text = "*Order Receipt*\n";
	if (branch?.name) {
		text += `Branch: ${branch.name}\n`;
	}
	if (order?.id) {
		text += `Order ID: ${order.id}\n`;
	}
	if (order?.totalAmount !== undefined) {
		text += `Total: ₹${Number(order.totalAmount).toFixed(2)}\n`;
	}

	if (order?.items && Array.isArray(order.items)) {
		text += "\n*Items:*\n";
		order.items.forEach((item: any) => {
			text += `- ${item.quantity}x ${item.name || "Item"} (₹${Number(item.price || 0).toFixed(2)})\n`;
		});
	}

	text += "\nThank you for your purchase!";

	const encodedText = encodeURIComponent(text);

	// Format phone number, stripping non-numeric chars
	const cleanPhone = formatWhatsAppPhone(customerPhone);

	return `https://wa.me/${cleanPhone}?text=${encodedText}`;
}

export function formatWhatsAppPhone(phone: string): string {
	const digits = (phone || "").replace(/\D/g, "");
	if (digits.length === 10) return `91${digits}`;
	return digits;
}

export function generateDeliveryReceiptWhatsAppLink(params: {
	customerName: string;
	customerPhone: string;
	orderLabel: string;
	totalAmount: number;
	paidAmount?: number;
	shortPaymentAmount?: number;
}) {
	const {
		customerName,
		customerPhone,
		orderLabel,
		totalAmount,
		paidAmount,
		shortPaymentAmount,
	} = params;

	let text = `*Evaluna Delivery Receipt*\n`;
	text += `Customer: ${customerName}\n`;
	text += `Order: ${orderLabel}\n`;
	text += `Total Bill: ₹${Number(totalAmount || 0).toFixed(2)}\n`;
	if (paidAmount !== undefined && paidAmount > 0) {
		text += `Paid: ₹${Number(paidAmount).toFixed(2)}\n`;
	}
	if (shortPaymentAmount && shortPaymentAmount > 0) {
		text += `Pending Balance (Bakaya): ₹${Number(shortPaymentAmount).toFixed(2)}\n`;
	}
	text += `\nThank you for your business!`;

	const cleanPhone = formatWhatsAppPhone(customerPhone);
	return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
}

export function generateDueReminderWhatsAppLink(params: {
	customerName: string;
	customerPhone: string;
	balanceAmount: number;
}) {
	const { customerName, customerPhone, balanceAmount } = params;
	const absAmount = Math.abs(Number(balanceAmount || 0)).toFixed(2);
	const text =
		balanceAmount !== 0
			? `Namaste ${customerName},\nAapke Evaluna account me ₹${absAmount} ka balance update hai. Kripya payment settle karne me madad karein.\nDhanyawad!`
			: `Namaste ${customerName},\nEvaluna ki taraf se sampark kiya ja raha hai. Kisi bhi naye order ya query ke liye reply karein.\nDhanyawad!`;

	const cleanPhone = formatWhatsAppPhone(customerPhone);
	return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
}

export function generateDailyClosingWhatsAppLink(params: {
	title?: string;
	revenue?: number;
	cashBalance?: number;
	expenses?: number;
	netProfit?: number;
	pendingCount?: number;
}) {
	const {
		title = "Evaluna Daily Closing Summary",
		revenue = 0,
		cashBalance = 0,
		expenses = 0,
		netProfit = 0,
		pendingCount,
	} = params;
	const today = new Date().toLocaleDateString("en-IN", {
		day: "2-digit",
		month: "short",
		year: "numeric",
	});
	let text = `*${title}* (${today})\n`;
	text += `Revenue / Sales: ₹${Number(revenue).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n`;
	text += `Cash Balance: ₹${Number(cashBalance).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n`;
	text += `Expenses: ₹${Number(expenses).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n`;
	text += `Net Profit: ₹${Number(netProfit).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n`;
	if (pendingCount !== undefined) {
		text += `Pending Items / Invoices: ${pendingCount}\n`;
	}
	return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function generateCustomerStatementWhatsAppLink(params: {
	customerName: string;
	customerPhone: string;
	orders: any[];
	storeCredit: number;
}) {
	const { customerName, customerPhone, orders = [], storeCredit = 0 } = params;
	const cutoff = new Date();
	cutoff.setDate(cutoff.getDate() - 30);

	const recentOrders = orders.filter((o) => {
		const dt = o.created_at ? new Date(o.created_at) : null;
		return dt && dt >= cutoff;
	});

	const totalBilled = recentOrders.reduce(
		(sum, o) => sum + (Number(o.total_amount) || 0),
		0,
	);

	let text = `*Evaluna 30-Day Account Statement*\n`;
	text += `Customer: ${customerName}\n`;
	text += `Orders (Last 30 Days): ${recentOrders.length}\n`;
	text += `Total Billed: ₹${totalBilled.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n`;

	if (recentOrders.length > 0) {
		text += `\n*Recent Bills:*\n`;
		recentOrders.slice(0, 8).forEach((o) => {
			const dtStr = o.created_at
				? new Date(o.created_at).toLocaleDateString("en-IN", {
						day: "2-digit",
						month: "short",
					})
				: "";
			text += `- #${o.id} (${dtStr}): ₹${Number(o.total_amount || 0).toFixed(2)}\n`;
		});
	}

	if (storeCredit < 0) {
		text += `\n*Pending Balance (Bakaya): ₹${Math.abs(storeCredit).toFixed(2)}*\n`;
	} else if (storeCredit > 0) {
		text += `\n*Available Store Credit: ₹${storeCredit.toFixed(2)}*\n`;
	} else {
		text += `\nAccount Settled (₹0.00 Due)\n`;
	}

	text += `\nDhanyawad!`;
	const cleanPhone = formatWhatsAppPhone(customerPhone);
	return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
}

export function generatePayslipWhatsAppLink(params: {
	employeeName: string;
	employeePhone?: string;
	month?: string | number;
	year?: string | number;
	grossSalary?: number;
	totalDeductions?: number;
	netSalary?: number;
}) {
	const {
		employeeName,
		employeePhone = "",
		month = "",
		year = "",
		grossSalary = 0,
		totalDeductions = 0,
		netSalary = 0,
	} = params;
	const period = [month, year].filter(Boolean).join(" / ");
	let text = `*Evaluna Salary Slip*${period ? ` (${period})` : ""}\n`;
	text += `Employee: ${employeeName}\n`;
	text += `Gross Salary: ₹${Number(grossSalary).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n`;
	text += `Deductions: ₹${Number(totalDeductions).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n`;
	text += `*Net Payable Salary: ₹${Number(netSalary).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}*\n`;
	text += `\nThank you for your hard work!`;

	const cleanPhone = formatWhatsAppPhone(employeePhone);
	return cleanPhone
		? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`
		: `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function generatePurchaseOrderWhatsAppLink(params: {
	poNumber: string;
	supplierName: string;
	supplierPhone?: string;
	totalAmount?: number;
	items?: Array<{ product_name?: string; name?: string; quantity?: number | string; price?: number | string }>;
}) {
	const { poNumber, supplierName, supplierPhone = "", totalAmount = 0, items = [] } = params;
	let text = `*Evaluna Purchase Order (${poNumber})*\n`;
	text += `Supplier: ${supplierName}\n`;
	if (items.length > 0) {
		text += `\n*Items:*\n`;
		items.slice(0, 12).forEach((item) => {
			text += `- ${item.product_name || item.name || "Item"} × ${item.quantity ?? 1} @ ₹${Number(item.price || 0).toFixed(2)}\n`;
		});
		if (items.length > 12) {
			text += `...and ${items.length - 12} more items\n`;
		}
	}
	text += `\n*Total PO Value: ₹${Number(totalAmount || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}*\n`;
	text += `Please confirm dispatch schedule. Thank you!`;

	const cleanPhone = formatWhatsAppPhone(supplierPhone);
	return cleanPhone
		? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`
		: `https://wa.me/?text=${encodeURIComponent(text)}`;
}
