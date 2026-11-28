/**
 * Notification Service — Phase 40
 * Handles template rendering, channel dispatch, scheduling, and retry logic.
 * This is a server-side service used by TRPC procedures and triggered automatically
 * by business events (sales, purchases, low stock, etc.).
 */

import { sendBrevoEmail } from "@evaluna/auth/email";
import { notificationQueue, notifications } from "@evaluna/db/schema";
import { and, eq, lt, lte } from "drizzle-orm";
import { db } from "@/lib/db";

// ── Types ─────────────────────────────────────────────────────────────────────
export type NotificationType =
	| "low_stock"
	| "expiry"
	| "damage"
	| "purchase"
	| "sale"
	| "payment_due"
	| "birthday"
	| "loyalty"
	| "campaign"
	| "info"
	| "warning"
	| "error";

export type NotificationChannel =
	| "in_app"
	| "email"
	| "sms"
	| "whatsapp"
	| "push";
export type NotificationPriority = "low" | "normal" | "high" | "critical";

export interface DispatchInput {
	type: NotificationType;
	title: string;
	message: string;
	priority?: NotificationPriority;
	userId?: number;
	branchId?: number;
	referenceType?: string;
	referenceId?: number;
	metadata?: Record<string, unknown>;
	scheduledAt?: Date;
	channels?: NotificationChannel[];
}

// ── Template Renderer ─────────────────────────────────────────────────────────
/**
 * Simple Handlebars-style template renderer.
 * Replaces {{key}} placeholders with values from the data object.
 */
export function renderTemplate(
	template: string,
	data: Record<string, unknown>,
): string {
	return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
		const val = data[key];
		return val !== undefined && val !== null ? String(val) : `{{${key}}}`;
	});
}

// ── Default Templates ─────────────────────────────────────────────────────────
export const DEFAULT_TEMPLATES: Record<
	NotificationType,
	{ subject?: string; body: string }
> = {
	low_stock: {
		subject: "Low Stock Alert: {{product_name}}",
		body: "Product '{{product_name}}' is running low. Current stock: {{current_stock}} units (Reorder level: {{reorder_level}}).",
	},
	expiry: {
		subject: "Expiry Alert: {{product_name}}",
		body: "Batch {{batch_number}} of '{{product_name}}' expires on {{expiry_date}}. Quantity: {{quantity}} units.",
	},
	damage: {
		subject: "Damage Report: {{product_name}}",
		body: "{{quantity}} units of '{{product_name}}' have been reported as damaged at branch {{branch_name}}.",
	},
	purchase: {
		subject: "Purchase Order Received",
		body: "GRN {{grn_number}} from {{supplier_name}} worth ₹{{total_amount}} has been received.",
	},
	sale: {
		subject: "New Sale Completed",
		body: "Order #{{order_id}} completed for ₹{{total_amount}}. Payment: {{payment_method}}.",
	},
	payment_due: {
		subject: "Payment Due: {{supplier_name}}",
		body: "Payment of ₹{{amount}} is due to {{supplier_name}} on {{due_date}}.",
	},
	birthday: {
		subject: "Happy Birthday {{customer_name}}!",
		body: "Wishing {{customer_name}} a very happy birthday! Use code BDAY{{year}} for a special discount today.",
	},
	loyalty: {
		subject: "Loyalty Update",
		body: "{{customer_name}} has earned {{points}} points! Total balance: {{total_points}} points. Tier: {{tier}}.",
	},
	campaign: {
		subject: "{{campaign_name}}",
		body: "{{campaign_message}}",
	},
	info: {
		body: "{{message}}",
	},
	warning: {
		subject: "Warning",
		body: "{{message}}",
	},
	error: {
		subject: "Error Alert",
		body: "{{message}}",
	},
};

// ── Channel Dispatchers ───────────────────────────────────────────────────────
async function dispatchEmail(
	recipient: string,
	subject: string,
	body: string,
): Promise<void> {
	console.log(`[EMAIL → ${recipient}] Subject: ${subject}\n${body}`);

	if (process.env.BREVO_API_KEY) {
		const html = `
			<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 580px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 8px; background: #ffffff;">
				<div style="margin-bottom: 16px;">
					<h2 style="font-size: 18px; font-weight: 700; color: #0f172a; margin: 0;">Evaluna ERP</h2>
				</div>
				<h3 style="font-size: 16px; font-weight: 600; color: #1e293b; margin-top: 16px;">${subject}</h3>
				<div style="font-size: 14px; line-height: 1.6; color: #334155; margin-top: 12px; white-space: pre-wrap;">${body}</div>
				<div style="margin-top: 24px; padding-top: 12px; border-top: 1px solid #f1f5f9; font-size: 12px; color: #94a3b8;">
					Evaluna ERP Automated Notification Service
				</div>
			</div>
		`;

		await sendBrevoEmail({
			to: recipient,
			subject,
			html,
		});
	}
}

async function dispatchSMS(recipient: string, body: string): Promise<void> {
	// Stub: integrate with Twilio / MSG91
	console.log(`[SMS → ${recipient}] ${body}`);
	// await twilio.messages.create({ to: recipient, from: process.env.TWILIO_FROM, body });
}

async function dispatchWhatsApp(
	recipient: string,
	body: string,
): Promise<void> {
	// Stub: integrate with Twilio WhatsApp / Interakt / AiSensy
	console.log(`[WHATSAPP → ${recipient}] ${body}`);
}

async function dispatchPush(
	deviceToken: string,
	title: string,
	body: string,
): Promise<void> {
	// Stub: integrate with Firebase Cloud Messaging
	console.log(`[PUSH → ${deviceToken}] ${title}: ${body}`);
	// await admin.messaging().send({ token: deviceToken, notification: { title, body } });
}

// ── Core Dispatch Function ────────────────────────────────────────────────────
/**
 * The main entry point for the notification system.
 * 1. Creates an in_app notification record.
 * 2. Enqueues external channel jobs based on user preferences.
 * 3. For immediate notifications, processes the queue synchronously.
 */
export async function dispatchNotification(
	input: DispatchInput,
): Promise<void> {
	const channels = input.channels ?? ["in_app"];

	// 1. Create the notification record
	const [notification] = await db
		.insert(notifications)
		.values({
			branch_id: input.branchId,
			user_id: input.userId,
			type: input.type,
			channel: "in_app",
			priority: input.priority ?? "normal",
			title: input.title,
			message: input.message,
			metadata: input.metadata as any,
			reference_type: input.referenceType,
			reference_id: input.referenceId,
			scheduled_at: input.scheduledAt,
			status: input.scheduledAt ? "pending" : "sent",
			sent_at: input.scheduledAt ? undefined : new Date(),
		})
		.returning();

	if (!notification) return;

	// 2. Enqueue external channel deliveries
	for (const channel of channels) {
		if (channel === "in_app") continue; // Already recorded as in-app

		const template = DEFAULT_TEMPLATES[input.type];
		const rendered = renderTemplate(
			template.body,
			(input.metadata as Record<string, unknown>) ?? {},
		);
		const subject = template.subject
			? renderTemplate(
					template.subject,
					(input.metadata as Record<string, unknown>) ?? {},
				)
			: input.title;

		// Determine recipient from metadata
		const recipient =
			(input.metadata?.email as string) ??
			(input.metadata?.phone as string) ??
			(input.metadata?.device_token as string) ??
			"";

		if (!recipient) continue;

		await db.insert(notificationQueue).values({
			notification_id: notification.id,
			channel,
			recipient,
			payload: { title: subject, body: rendered, subject } as any,
			status: input.scheduledAt ? "queued" : "queued",
			next_retry_at: input.scheduledAt ?? new Date(),
		});
	}
}

// ── Alert Trigger Helpers ─────────────────────────────────────────────────────
export async function triggerLowStockAlert(opts: {
	productName: string;
	currentStock: number;
	reorderLevel: number;
	branchId: number;
}): Promise<void> {
	await dispatchNotification({
		type: "low_stock",
		priority: "high",
		title: `Low Stock: ${opts.productName}`,
		message: `Only ${opts.currentStock} units remaining (reorder at ${opts.reorderLevel})`,
		branchId: opts.branchId,
		metadata: {
			product_name: opts.productName,
			current_stock: opts.currentStock,
			reorder_level: opts.reorderLevel,
		},
		channels: ["in_app", "push"],
	});
}

export async function triggerPaymentDueAlert(opts: {
	supplierName: string;
	amount: number;
	dueDate: string;
	userId: number;
}): Promise<void> {
	await dispatchNotification({
		type: "payment_due",
		priority: "high",
		title: `Payment Due: ${opts.supplierName}`,
		message: `₹${opts.amount} due on ${opts.dueDate}`,
		userId: opts.userId,
		metadata: {
			supplier_name: opts.supplierName,
			amount: opts.amount,
			due_date: opts.dueDate,
		},
		channels: ["in_app", "email"],
	});
}

export async function triggerBirthdayAlert(opts: {
	customerName: string;
	email: string;
	year: number;
}): Promise<void> {
	await dispatchNotification({
		type: "birthday",
		priority: "normal",
		title: `Happy Birthday, ${opts.customerName}!`,
		message: `Sending birthday wishes and promo code to ${opts.customerName}`,
		metadata: {
			customer_name: opts.customerName,
			email: opts.email,
			year: opts.year,
		},
		channels: ["in_app", "email", "whatsapp"],
	});
}

export async function triggerSaleAlert(opts: {
	orderId: number;
	totalAmount: number;
	paymentMethod: string;
	branchId: number;
}): Promise<void> {
	await dispatchNotification({
		type: "sale",
		priority: "low",
		title: `Sale Completed — ₹${opts.totalAmount}`,
		message: `Order #${opts.orderId} completed via ${opts.paymentMethod}`,
		branchId: opts.branchId,
		referenceType: "order",
		referenceId: opts.orderId,
		metadata: {
			order_id: opts.orderId,
			total_amount: opts.totalAmount,
			payment_method: opts.paymentMethod,
		},
		channels: ["in_app"],
	});
}

// ── Bilingual Helper ──────────────────────────────────────────────────────────
/**
 * Compose a bilingual message: "EN | HI" format stored in notification.message.
 * Client renders both or only one based on locale.
 */
export function bilingual(en: string, hi: string): string {
	return `${en} | ${hi}`;
}

// ── Workflow Flow-Event Notification Helpers ──────────────────────────────────

/** Notify Salespersons & Managers that a customer placed an online order needing phone review. (customer.submitOrder) */
export async function notifyCustomerOrderPlaced(opts: {
	orderId: number;
	customerName: string;
	itemCount: number;
	branchId?: number | null;
	staffId?: number | null;
}): Promise<void> {
	const { staff } = require("@evaluna/db/schema");
	// If specific staffId not passed, target all sales / manager staff
	let targetStaffIds: number[] = opts.staffId ? [opts.staffId] : [];
	if (targetStaffIds.length === 0) {
		const salesStaff = await db
			.select({ id: staff.id, role: staff.role })
			.from(staff);
		targetStaffIds = salesStaff
			.filter((s) => {
				const r = (s.role || "").toLowerCase();
				return (
					r.includes("sales") || r.includes("manager") || r.includes("admin")
				);
			})
			.map((s) => s.id);
	}

	for (const sId of targetStaffIds) {
		await dispatchNotification({
			type: "sales",
			priority: "high",
			title: `🔔 New Customer Order ORD-${opts.orderId}`,
			message: bilingual(
				`New order ORD-${opts.orderId} from ${opts.customerName} (${opts.itemCount} items) is awaiting phone review.`,
				`नया ग्राहक ऑर्डर ORD-${opts.orderId} (${opts.customerName}, ${opts.itemCount} आइटम) आया है। कृपया कॉल कर रिव्यू करें।`,
			),
			branchId: opts.branchId ?? undefined,
			userId: sId,
			referenceType: "orders",
			referenceId: opts.orderId,
			channels: ["in_app"],
			metadata: {
				order_id: opts.orderId,
				customer_name: opts.customerName,
				item_count: opts.itemCount,
				flow_event: "customer_order_placed",
			},
		});
	}
}

/** Notify Picker that a new order was created and needs picking. (orders.create) */
export async function notifyOrderCreated(opts: {
	orderId: number;
	customerName: string;
	branchId: number;
	staffId?: number | null;
}): Promise<void> {
	await dispatchNotification({
		type: "picking",
		priority: "high",
		title: `New Order ORD-${opts.orderId}`,
		message: bilingual(
			`New order ORD-${opts.orderId} for ${opts.customerName} has been placed. Please pick the items.`,
			`नया ऑर्डर ORD-${opts.orderId} (${opts.customerName}) आया है। कृपया आइटम पिक करें।`,
		),
		branchId: opts.branchId,
		userId: opts.staffId ?? undefined,
		referenceType: "orders",
		referenceId: opts.orderId,
		channels: ["in_app"],
		metadata: {
			order_id: opts.orderId,
			customer_name: opts.customerName,
			flow_event: "order_created",
		},
	});
}

/** Notify Packer that picking is done — ready to pack. (picker.completePickList) */
export async function notifyPickComplete(opts: {
	orderId: number;
	customerName: string;
	branchId: number;
	staffId?: number | null;
}): Promise<void> {
	await dispatchNotification({
		type: "packing",
		priority: "high",
		title: `Picking Done — ORD-${opts.orderId}`,
		message: bilingual(
			`Order ORD-${opts.orderId} (${opts.customerName}) has been fully picked. Please pack it now.`,
			`ऑर्डर ORD-${opts.orderId} (${opts.customerName}) की पिकिंग पूरी हो गई। अब पैकिंग करें।`,
		),
		branchId: opts.branchId,
		userId: opts.staffId ?? undefined,
		referenceType: "orders",
		referenceId: opts.orderId,
		channels: ["in_app"],
		metadata: {
			order_id: opts.orderId,
			customer_name: opts.customerName,
			flow_event: "pick_complete",
		},
	});
}

/** Notify Manager & Driver that packing is done — order ready for dispatch. (packer.packOrder) */
export async function notifyPackComplete(opts: {
	orderId: number;
	customerName: string;
	packageNumber: string;
	packerName: string;
	branchId: number;
	staffId?: number | null;
}): Promise<void> {
	await dispatchNotification({
		type: "delivery",
		priority: "high",
		title: `Packed — ORD-${opts.orderId}`,
		message: bilingual(
			`Order ORD-${opts.orderId} (${opts.customerName}) packed by ${opts.packerName} [Pkg: ${opts.packageNumber}]. Ready for driver dispatch.`,
			`ऑर्डर ORD-${opts.orderId} (${opts.customerName}) ${opts.packerName} ने पैक कर दिया [Pkg: ${opts.packageNumber}]। ड्राइवर को डिस्पैच करें।`,
		),
		branchId: opts.branchId,
		userId: opts.staffId ?? undefined,
		referenceType: "orders",
		referenceId: opts.orderId,
		channels: ["in_app"],
		metadata: {
			order_id: opts.orderId,
			customer_name: opts.customerName,
			package_number: opts.packageNumber,
			packer_name: opts.packerName,
			flow_event: "pack_complete",
		},
	});
}

/** Notify Driver that a trip has been assigned. (delivery.createTripDirect) */
export async function notifyTripAssigned(opts: {
	tripId: number;
	driverName: string;
	stopsCount: number;
	branchId: number;
	staffId?: number | null;
}): Promise<void> {
	await dispatchNotification({
		type: "delivery",
		priority: "high",
		title: `Trip #${opts.tripId} Assigned to You`,
		message: bilingual(
			`Trip #${opts.tripId} with ${opts.stopsCount} stop(s) has been assigned to you. Prepare for delivery.`,
			`ट्रिप #${opts.tripId} में ${opts.stopsCount} स्टॉप आपको असाइन हुए हैं। डिलीवरी की तैयारी करें।`,
		),
		branchId: opts.branchId,
		userId: opts.staffId ?? undefined,
		referenceType: "trips",
		referenceId: opts.tripId,
		channels: ["in_app"],
		metadata: {
			trip_id: opts.tripId,
			driver_name: opts.driverName,
			stops_count: opts.stopsCount,
			flow_event: "trip_assigned",
		},
	});
}

/** Notify Driver that manager dispatched their trip — go deliver! (delivery.updateTripStatus → active) */
export async function notifyTripDispatched(opts: {
	tripId: number;
	driverName: string;
	stopsCount: number;
	routeName: string;
	branchId: number;
	staffId?: number | null;
}): Promise<void> {
	await dispatchNotification({
		type: "delivery",
		priority: "critical",
		title: `Start Delivery — Trip #${opts.tripId}`,
		message: bilingual(
			`Manager dispatched Trip #${opts.tripId} (${opts.routeName}) with ${opts.stopsCount} stop(s). All stops are now in your app!`,
			`मैनेजर ने ट्रिप #${opts.tripId} (${opts.routeName}) डिस्पैच किया है। ${opts.stopsCount} स्टॉप आपके ऐप में दिख रहे हैं।`,
		),
		branchId: opts.branchId,
		userId: opts.staffId ?? undefined,
		referenceType: "trips",
		referenceId: opts.tripId,
		channels: ["in_app"],
		metadata: {
			trip_id: opts.tripId,
			driver_name: opts.driverName,
			stops_count: opts.stopsCount,
			route_name: opts.routeName,
			flow_event: "trip_dispatched",
		},
	});
}

/** Notify Finance and Salesperson that driver collected payment from a customer stop (including any pending/short amount or advance). (driver.submitDeliveryHandover) */
export async function notifyDriverCollected(opts: {
	orderId: number | null;
	stopId: number;
	cashAmount: number;
	onlineAmount: number;
	invoiceTotal?: number;
	shortAmount?: number;
	shortReason?: string;
	driverName: string;
	customerName: string;
	salespersonUid?: string | null;
	branchId: number;
	staffId?: number | null;
}): Promise<void> {
	const total = opts.cashAmount + opts.onlineAmount;
	const methods: string[] = [];
	if (opts.cashAmount > 0) methods.push(`Cash ₹${opts.cashAmount}`);
	if (opts.onlineAmount > 0) methods.push(`Online ₹${opts.onlineAmount}`);
	const methodStr = methods.join(" + ") || "₹0";

	const hasShort = (opts.shortAmount ?? 0) > 0.01;
	const shortMsgEn = hasShort
		? ` [⚠️ Short/Udhaar: ₹${opts.shortAmount} (${opts.shortReason || "Customer promised later"})]`
		: "";
	const shortMsgHi = hasShort
		? ` [⚠️ बकाया/उधार: ₹${opts.shortAmount} (${opts.shortReason || "बाद में भुगतान का अनुरोध"})]`
		: "";

	// 1. Notify Finance
	await dispatchNotification({
		type: "finance",
		priority: hasShort ? "high" : "normal",
		title: hasShort
			? `⚠️ Payment Short ₹${opts.shortAmount} — ${opts.customerName}`
			: `₹${total} Collected — ${opts.customerName}`,
		message: bilingual(
			`Driver ${opts.driverName} collected ${methodStr} from ${opts.customerName}${opts.orderId ? ` (ORD-${opts.orderId})` : ""}.${shortMsgEn} Awaiting reconciliation.`,
			`ड्राइवर ${opts.driverName} ने ${opts.customerName}${opts.orderId ? ` (ORD-${opts.orderId})` : ""} से ${methodStr} लिया।${shortMsgHi} रिकंसिलिएशन बाकी है।`,
		),
		branchId: opts.branchId,
		userId: opts.staffId ?? undefined,
		referenceType: "orders",
		referenceId: opts.orderId ?? undefined,
		channels: ["in_app"],
		metadata: {
			order_id: opts.orderId,
			stop_id: opts.stopId,
			cash_amount: opts.cashAmount,
			online_amount: opts.onlineAmount,
			total,
			short_amount: opts.shortAmount ?? 0,
			short_reason: opts.shortReason ?? null,
			driver_name: opts.driverName,
			customer_name: opts.customerName,
			flow_event: "driver_collected",
		},
	});

	// 2. Notify Salesperson (broadcast to sales or specific staff if sales user UID known)
	try {
		await dispatchNotification({
			type: "sales",
			priority: hasShort ? "high" : "normal",
			title: hasShort
				? `⚠️ Delivery Short Payment: ₹${opts.shortAmount} Udhaar — ${opts.customerName}`
				: `✓ Order Delivered & Collected — ${opts.customerName}`,
			message: bilingual(
				`Driver ${opts.driverName} delivered order ${opts.orderId ? `ORD-${opts.orderId}` : ""} to ${opts.customerName}. Collected: ${methodStr}.${shortMsgEn}`,
				`ड्राइवर ${opts.driverName} ने ${opts.customerName} को ऑर्डर ${opts.orderId ? `ORD-${opts.orderId}` : ""} डिलीवर किया। संग्रह: ${methodStr}।${shortMsgHi}`,
			),
			branchId: opts.branchId,
			referenceType: "orders",
			referenceId: opts.orderId ?? undefined,
			channels: ["in_app"],
			metadata: {
				order_id: opts.orderId,
				stop_id: opts.stopId,
				cash_amount: opts.cashAmount,
				online_amount: opts.onlineAmount,
				short_amount: opts.shortAmount ?? 0,
				short_reason: opts.shortReason ?? null,
				customer_name: opts.customerName,
				flow_event: "driver_delivery_completed",
			},
		});
	} catch (sErr) {
		console.warn("[notifyDriverCollected] Sales notification fallback:", sErr);
	}
}

/** Notify Manager that a trip is fully complete. (driver.submitDeliveryHandover — last stop) */
export async function notifyTripCompleted(opts: {
	tripId: number;
	driverName: string;
	totalCollected: number;
	branchId: number;
	staffId?: number | null;
}): Promise<void> {
	await dispatchNotification({
		type: "info",
		priority: "high",
		title: `Trip #${opts.tripId} Complete`,
		message: bilingual(
			`Driver ${opts.driverName} completed all deliveries for Trip #${opts.tripId}. Total collected: ₹${opts.totalCollected}.`,
			`ड्राइवर ${opts.driverName} ने ट्रिप #${opts.tripId} की सभी डिलीवरी पूरी की। कुल कलेक्शन: ₹${opts.totalCollected}।`,
		),
		branchId: opts.branchId,
		userId: opts.staffId ?? undefined,
		referenceType: "trips",
		referenceId: opts.tripId,
		channels: ["in_app"],
		metadata: {
			trip_id: opts.tripId,
			driver_name: opts.driverName,
			total_collected: opts.totalCollected,
			flow_event: "trip_completed",
		},
	});
}

// ── Queue Processor (Retry Engine) ────────────────────────────────────────────
/**
 * Process pending/failed items in the notification_queue.
 * Should be called by a cron/setInterval background job.
 * Retries up to 3 times with exponential backoff (1m, 5m, 15m).
 */
const MAX_RETRIES = 3;

export async function processNotificationQueue(): Promise<void> {
	const due = await db
		.select()
		.from(notificationQueue)
		.where(
			and(
				eq(notificationQueue.status, "queued"),
				lte(notificationQueue.next_retry_at, new Date()),
				lt(notificationQueue.retry_count, MAX_RETRIES),
			),
		)
		.limit(50);

	for (const item of due) {
		const payload = item.payload as {
			title: string;
			body: string;
			subject?: string;
		};

		try {
			// Mark as processing
			await db
				.update(notificationQueue)
				.set({ status: "processing" })
				.where(eq(notificationQueue.id, item.id));

			if (item.channel === "email") {
				await dispatchEmail(
					item.recipient,
					payload.subject ?? payload.title,
					payload.body,
				);
			} else if (item.channel === "sms") {
				await dispatchSMS(item.recipient, payload.body);
			} else if (item.channel === "whatsapp") {
				await dispatchWhatsApp(item.recipient, payload.body);
			} else if (item.channel === "push") {
				await dispatchPush(item.recipient, payload.title, payload.body);
			}

			// Mark as sent
			await db
				.update(notificationQueue)
				.set({ status: "sent", processed_at: new Date() })
				.where(eq(notificationQueue.id, item.id));
		} catch (err) {
			const newRetryCount = (item.retry_count ?? 0) + 1;
			// Exponential backoff: 1min, 5min, 15min
			const backoffMinutes = [1, 5, 15][newRetryCount - 1] ?? 15;
			const nextRetry = new Date(Date.now() + backoffMinutes * 60 * 1000);

			await db
				.update(notificationQueue)
				.set({
					status: newRetryCount >= MAX_RETRIES ? "failed" : "queued",
					retry_count: newRetryCount,
					next_retry_at: nextRetry,
					last_error: err instanceof Error ? err.message : "Unknown error",
				})
				.where(eq(notificationQueue.id, item.id));
		}
	}
}
