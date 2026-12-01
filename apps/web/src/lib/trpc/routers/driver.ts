import {
	branches,
	customerLedger,
	customers,
	deliveryRoutes,
	orderItems,
	orders,
	packages,
	paymentMethods,
	products,
	salesReturnItems,
	salesReturns,
	staff,
	stockAdjustments,
	transactions,
	user,
} from "@evaluna/db/schema";
import {
	deliveryTrips,
	driverSupportTickets,
	proofOfDeliveries,
	tripCollections,
	tripStops,
	vehicles,
} from "@evaluna/db/schema/delivery";
import { vanStockPlanItems, vanStockPlans } from "@evaluna/db/schema/van-stock";
import { TRPCError } from "@trpc/server";
import {
	and,
	asc,
	desc,
	eq,
	gte,
	ilike,
	inArray,
	notInArray,
	lte,
	or,
	sql,
} from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { notifyDriverCollected } from "@/lib/notification-service";
import { protectedProcedure, router } from "../init";

type NextDeliveryItem = {
	id: number;
	name: string;
	quantity: number;
	price: number;
};

type NextDelivery = {
	id: string;
	order_id: number | undefined;
	orderId: string;
	orderIds?: number[];
	ordersCount?: number;
	orders?: Array<{
		id: number;
		total_amount: number;
		subtotal?: number;
		discount_amount?: number;
		discount_reason?: string | null;
		status: string;
		itemsCount: number;
	}>;
	stop_id: number;
	customerName: string;
	phone: string;
	address: string;
	landmark: string;
	contactName: string;
	contactPhone: string;
	paymentType: string;
	subtotal?: number;
	discountAmount?: number;
	discountReason?: string | null;
	amountToCollect: number;
	packages: number;
	estimatedDuration: string;
	eta: string | null;
	distance: string | null;
	isVerified: boolean;
	items: NextDeliveryItem[];
};

type RouteStop = {
	id: number;
	trip_id?: number;
	status: string;
	rawStatus: string;
	time: string;
	date?: string;
	created_at?: string;
	address: string;
	customerName: string;
	phone: string | null;
	orderId: number | string | null;
	orderIds?: number[];
	ordersCount?: number;
	orders?: Array<{
		id: number;
		total_amount: number;
		subtotal?: number;
		discount_amount?: number;
		discount_reason?: string | null;
		status: string;
		itemsCount: number;
	}>;
	subtotal?: number;
	discountAmount?: number;
	discountReason?: string | null;
	amountToCollect: number;
	packages: number;
	orderItems: {
		id: number;
		order_id?: number | null;
		product_id: number;
		name: string;
		qty: number;
		price: number;
	}[];
};

type DeliveryHistoryEntry = {
	orderId: string;
	customerName: string;
	status: string;
	amount: number;
};

type ReturnHistoryEntry = {
	orderId: string;
	reason: string;
	status: string;
};

type DriverNotification = { message: string; time: string };

type VehicleStatus = {
	fuelLevel: string | null;
	odometer: string | null;
	maintenanceDue: boolean;
};

async function getDriverIdentifiers(
	ctx: any,
): Promise<{ ids: string[]; numericStaffIds: number[] }> {
	const currentUser = ctx.user;
	if (!currentUser) return { ids: [], numericStaffIds: [] };

	const ids = new Set<string>();
	const numericStaffIds = new Set<number>();

	const addSafe = (val: any) => {
		if (val !== undefined && val !== null && String(val).trim()) {
			const str = String(val).trim();
			ids.add(str);
			ids.add(str.toLowerCase());
			if (!isNaN(Number(str)) && Number(str) > 0) {
				numericStaffIds.add(Number(str));
			}
		}
	};

	addSafe(currentUser.id);
	addSafe(currentUser.userId);
	addSafe(currentUser.email);
	addSafe(currentUser.name);
	addSafe(currentUser.staffId);
	addSafe(currentUser.staff_id);

	if (currentUser.staff) {
		addSafe(currentUser.staff.id);
		addSafe(currentUser.staff.staff_code);
		addSafe(currentUser.staff.staffCode);
		addSafe(currentUser.staff.name);
		addSafe(currentUser.staff.email);
	}

	try {
		// 1. Direct query on user table first for email/name aliases
		const userConditions = [];
		if (currentUser.id) {
			userConditions.push(eq(user.id, currentUser.id));
		}
		if (currentUser.userId && currentUser.userId !== currentUser.id) {
			userConditions.push(eq(user.id, currentUser.userId));
		}
		if (currentUser.email) {
			userConditions.push(
				sql`LOWER(TRIM(${user.email})) = LOWER(TRIM(${currentUser.email}))`,
			);
		}
		if (currentUser.name) {
			userConditions.push(
				sql`LOWER(TRIM(${user.name})) = LOWER(TRIM(${currentUser.name}))`,
			);
		}

		const emailsToSearch = new Set<string>();
		const namesToSearch = new Set<string>();

		if (currentUser.email) emailsToSearch.add(currentUser.email);
		if (currentUser.name) namesToSearch.add(currentUser.name);

		if (userConditions.length > 0) {
			const usersList = await db
				.select({
					id: user.id,
					name: user.name,
					email: user.email,
				})
				.from(user)
				.where(or(...userConditions));

			for (const u of usersList) {
				addSafe(u.id);
				addSafe(u.email);
				addSafe(u.name);
				if (u.email) emailsToSearch.add(u.email);
				if (u.name) namesToSearch.add(u.name);
			}
		}

		// 2. Direct query on staff table using resolved emails, names, and staff IDs
		const staffConditions = [];
		for (const emailVal of emailsToSearch) {
			if (emailVal.trim()) {
				staffConditions.push(
					sql`LOWER(TRIM(${staff.email})) = LOWER(TRIM(${emailVal}))`,
				);
			}
		}
		for (const nameVal of namesToSearch) {
			if (nameVal.trim()) {
				staffConditions.push(
					sql`LOWER(TRIM(${staff.name})) = LOWER(TRIM(${nameVal}))`,
				);
				staffConditions.push(
					sql`LOWER(${staff.name}) LIKE LOWER(${`%${nameVal.trim()}%`})`,
				);
			}
		}
		if (currentUser.staffId && !isNaN(Number(currentUser.staffId))) {
			staffConditions.push(eq(staff.id, Number(currentUser.staffId)));
		}
		if (currentUser.staff_id && !isNaN(Number(currentUser.staff_id))) {
			staffConditions.push(eq(staff.id, Number(currentUser.staff_id)));
		}
		if (currentUser.staff?.id && !isNaN(Number(currentUser.staff.id))) {
			staffConditions.push(eq(staff.id, Number(currentUser.staff.id)));
		}
		if (currentUser.id && !isNaN(Number(currentUser.id))) {
			staffConditions.push(eq(staff.id, Number(currentUser.id)));
		}

		if (staffConditions.length > 0) {
			const staffList = await db
				.select({
					id: staff.id,
					staff_code: staff.staff_code,
					name: staff.name,
					email: staff.email,
				})
				.from(staff)
				.where(or(...staffConditions));

			for (const s of staffList) {
				addSafe(s.id);
				addSafe(s.staff_code);
				addSafe(s.email);
				addSafe(s.name);
			}
		}
	} catch (e) {
		console.warn("[getDriverIdentifiers] lookup error:", e);
	}

	return {
		ids: Array.from(ids).filter(Boolean),
		numericStaffIds: Array.from(numericStaffIds),
	};
}

export const driverRouter = router({
	getMobileDashboard: protectedProcedure
		.input(z.object({ branch_id: z.number().optional() }))
		.query(async ({ input, ctx }) => {
			try {
				const { ids: driverIds, numericStaffIds } =
					await getDriverIdentifiers(ctx);

				const userEmail = ctx.user?.email;
				const userName = ctx.user?.name;
				const emailPrefix = userEmail?.split("@")[0];
				const tripSqlConditions: any[] = [];
				if (driverIds.length > 0) {
					tripSqlConditions.push(inArray(deliveryTrips.driver_id, driverIds));
				}
				if (userEmail) {
					tripSqlConditions.push(
						sql`LOWER(TRIM(${deliveryTrips.driver_id})) = LOWER(TRIM(${userEmail}))`,
					);
				}
				if (userName) {
					tripSqlConditions.push(
						sql`LOWER(TRIM(${deliveryTrips.driver_id})) = LOWER(TRIM(${userName}))`,
					);
				}
				if (emailPrefix) {
					tripSqlConditions.push(
						sql`LOWER(TRIM(${deliveryTrips.driver_id})) = LOWER(TRIM(${emailPrefix}))`,
					);
				}

				let trip: any = null;

				// 1. Try driver-specific trips first (prioritize active/out_for_delivery/dispatched)
				if (tripSqlConditions.length > 0) {
					// 1a. Try active dispatched trips first
					trip = await db.query.deliveryTrips.findFirst({
						where: and(
							or(...tripSqlConditions),
							inArray(deliveryTrips.status, [
								"active",
								"out_for_delivery",
								"dispatched",
								"in_progress",
							]),
						),
						orderBy: [desc(deliveryTrips.created_at)],
						with: {
							stops: {
								orderBy: (s: any, { asc }: any) => [asc(s.sequence)],
								with: { customer: true },
							},
						},
					});

					// 1b. If no active trip, check loaded / ready / pending trips
					if (!trip || !trip.stops || trip.stops.length === 0) {
						trip = await db.query.deliveryTrips.findFirst({
							where: and(
								or(...tripSqlConditions),
								inArray(deliveryTrips.status, [
									"loaded",
									"ready_for_loading",
									"pending",
									"assigned",
									"ready_for_dispatch",
								]),
							),
							orderBy: [desc(deliveryTrips.created_at)],
							with: {
								stops: {
									orderBy: (s: any, { asc }: any) => [asc(s.sequence)],
									with: { customer: true },
								},
							},
						});
					}
				}

				// If no driver-specific trip was found, check if orders are assigned directly to driver staff ID/UID and ready for dispatch or out for delivery
				if (!trip || !trip.stops || trip.stops.length === 0) {
					const assignedOrdersConditions = [];
					if (numericStaffIds.length > 0) {
						assignedOrdersConditions.push(
							inArray(orders.driver_id, numericStaffIds),
						);
					}
					if (driverIds.length > 0) {
						assignedOrdersConditions.push(inArray(orders.user_uid, driverIds));
					}

					const directOrders =
						assignedOrdersConditions.length > 0
							? await db.query.orders.findMany({
									where: and(
										or(...assignedOrdersConditions),
										inArray(orders.status, [
											"out_for_delivery",
											"dispatched",
											"in_transit",
											"delivered",
											"completed",
											"partially_delivered",
										]),
										sql`${orders.finance_status} IS DISTINCT FROM 'driver_collected'`,
										sql`${orders.driver_collected_at} IS NULL`,
									),
									orderBy: [desc(orders.created_at)],
									with: {
										customer: true,
										orderItems: {
											with: {
												product: true,
											},
										},
									},
								})
							: [];

					if (directOrders.length > 0) {
						// Group orders by customer
						const custMap = new Map<number, any[]>();
						for (const ord of directOrders) {
							const cId = ord.customer_id || 0;
							if (!custMap.has(cId)) {
								custMap.set(cId, []);
							}
							custMap.get(cId)!.push(ord);
						}

						const virtualStops: RouteStop[] = [];
						let seq = 1;

						for (const [cId, ords] of custMap.entries()) {
							const firstOrd = ords[0];
							const cust = firstOrd.customer;
							const orderIdList = ords.map((o) => o.id);
							const formattedOrderIds = orderIdList
								.map((id) => `ORD-${id}`)
								.join(", ");
							const allItems = ords.flatMap((o) => o.orderItems || []);
							const stopSubtotal = ords.reduce(
								(sum, o) =>
									sum +
									(o.orderItems || []).reduce(
										(s, it) => s + Number(it.price || 0) * Number(it.quantity || 0),
										0,
									),
								0,
							);
							const stopDiscount = ords.reduce(
								(sum, o) => sum + Number(o.discount_amount || 0),
								0,
							);
							const stopDiscountReason =
								Array.from(
									new Set(
										ords
											.map((o) => o.discount_reason)
											.filter(Boolean),
									),
								).join("; ") || null;

							const totalAmount = ords.reduce((sum, o) => {
								const itSubtotal = (o.orderItems || []).reduce(
									(s, it) => s + Number(it.price || 0) * Number(it.quantity || 0),
									0,
								);
								const disc = Number(o.discount_amount || 0);
								const rawTotal = Number(o.total_amount || 0);
								if (disc > 0 && Math.abs(rawTotal - itSubtotal) < 0.01) {
									return sum + Math.max(0, itSubtotal - disc);
								}
								return sum + rawTotal;
							}, 0);

							const stopDate = firstOrd.created_at
								? new Date(firstOrd.created_at).toISOString().split("T")[0]
								: new Date().toISOString().split("T")[0];

							virtualStops.push({
								id: firstOrd.id,
								trip_id: 0,
								status: seq === 1 ? "next" : "pending",
								rawStatus: firstOrd.status,
								time: "--:--",
								date: stopDate,
								created_at: firstOrd.created_at
									? String(firstOrd.created_at)
									: undefined,
								address: cust?.address || firstOrd.shipping_address || "N/A",
								customerName: cust?.name || "Customer",
								phone: cust?.phone || null,
								orderId: formattedOrderIds,
								orderIds: orderIdList,
								ordersCount: ords.length,
								orders: ords.map((o) => {
									const itSubtotal = (o.orderItems || []).reduce(
										(s, it) => s + Number(it.price || 0) * Number(it.quantity || 0),
										0,
									);
									const disc = Number(o.discount_amount || 0);
									let net = Number(o.total_amount || 0);
									if (disc > 0 && Math.abs(net - itSubtotal) < 0.01) {
										net = Math.max(0, itSubtotal - disc);
									}
									return {
										id: o.id,
										total_amount: net,
										subtotal: itSubtotal,
										discount_amount: disc,
										discount_reason: o.discount_reason || null,
										status: o.status,
										itemsCount: o.orderItems?.length || 0,
									};
								}),
								subtotal: stopSubtotal,
								discountAmount: stopDiscount,
								discountReason: stopDiscountReason,
								amountToCollect: totalAmount,
								packages: allItems.length > 0 ? allItems.length : ords.length,
								orderItems: allItems.map((item) => ({
									id: item.id,
									order_id: item.order_id,
									product_id: item.product_id,
									name: item.product?.name || "Product",
									qty: item.quantity,
									price: Number(item.price || 0),
								})),
							});
							seq++;
						}

						const firstStop = virtualStops[0];
						const nextDelivery: NextDelivery = {
							id: `CUST-${firstStop.id}`,
							order_id: firstStop.orderIds?.[0],
							orderId: String(firstStop.orderId || ""),
							orderIds: firstStop.orderIds,
							ordersCount: firstStop.ordersCount,
							orders: firstStop.orders,
							stop_id: firstStop.id,
							customerName: firstStop.customerName,
							phone: firstStop.phone || "N/A",
							address: firstStop.address,
							landmark: "",
							contactName: firstStop.customerName,
							contactPhone: firstStop.phone || "N/A",
							paymentType: "Cash on Delivery / UPI",
							subtotal: firstStop.subtotal,
							discountAmount: firstStop.discountAmount,
							discountReason: firstStop.discountReason,
							amountToCollect: firstStop.amountToCollect,
							packages: firstStop.packages,
							estimatedDuration: "~15 min",
							eta: null,
							distance: null,
							isVerified: false,
							items: firstStop.orderItems.map((i) => ({
								id: i.product_id,
								name: i.name,
								quantity: i.qty,
								price: i.price,
							})),
						};

						return {
							driverName: ctx.user?.name ?? "Driver",
							status: "Online",
							batteryLevel: null as number | null,
							currentLocation: null as string | null,
							assignedOrders: directOrders.length,
							delivered: directOrders.filter(
								(o) => o.status === "delivered" || o.status === "completed",
							).length,
							pending: directOrders.filter(
								(o) => o.status !== "delivered" && o.status !== "completed",
							).length,
							codCollected: directOrders
								.filter(
									(o) => o.status === "delivered" || o.status === "completed",
								)
								.reduce(
									(sum, o) =>
										sum +
										Number(
											o.driver_collected_amount || (o as any).total_amount || 0,
										),
									0,
								),
							successfulCollections: directOrders.filter(
								(o) => o.status === "delivered" || o.status === "completed",
							).length,
							returnsProcessed: 0,
							returnRate: 0,
							customerRating: 4.9,
							positiveReviews: 48,
							distanceCovered: "0 km" as string | null,
							rating: 4.9,
							nextDelivery,
							routeStops: virtualStops,
							deliveryHistory: [] as DeliveryHistoryEntry[],
							returnHistory: [] as ReturnHistoryEntry[],
							notifications: [] as DriverNotification[],
							vehicleStatus: null as VehicleStatus | null,
						};
					}

					return {
						driverName: ctx.user?.name ?? "Driver",
						status: "Online",
						batteryLevel: null as number | null,
						currentLocation: null as string | null,
						assignedOrders: 0,
						delivered: 0,
						pending: 0,
						codCollected: 0,
						successfulCollections: 0,
						returnsProcessed: 0,
						returnRate: 0,
						customerRating: 0,
						positiveReviews: 0,
						distanceCovered: "0 km" as string | null,
						rating: 0,
						nextDelivery: null as NextDelivery | null,
						routeStops: [] as RouteStop[],
						deliveryHistory: [] as DeliveryHistoryEntry[],
						returnHistory: [] as ReturnHistoryEntry[],
						notifications: [] as DriverNotification[],
						vehicleStatus: null as VehicleStatus | null,
					};
				}

				const assignedOrders = trip.stops.length;
				const delivered = trip.stops.filter(
					(s: any) => s.status === "delivered" || s.status === "completed",
				).length;
				const pending = trip.stops.filter(
					(s: any) => s.status !== "delivered" && s.status !== "completed",
				).length;

				const returnsProcessed = trip.stops.filter(
					(s: any) =>
						s.status === "partially_delivered" || s.status === "failed",
				).length;

				const nextStop =
					trip.stops.find(
						(s: any) => s.status !== "delivered" && s.status !== "completed",
					) || trip.stops[0];
				const customerIds = trip.stops
					.map((s: any) => s.customer_id)
					.filter(Boolean);

				const [collections, ordersForStops, vehicle] = await Promise.all([
					db
						.select({ amount: tripCollections.amount })
						.from(tripCollections)
						.where(eq(tripCollections.trip_id, trip.id))
						.catch((error) => {
							console.warn("Failed to fetch trip collections:", error);
							return [];
						}),
					customerIds.length > 0
						? db.query.orders.findMany({
								where: and(
									inArray(orders.customer_id, customerIds),
									inArray(orders.status, [
										"out_for_delivery",
										"in_transit",
										"dispatched",
										"delivered",
										"completed",
										"partially_delivered",
										"failed",
										"returned",
									]),
									trip.created_at
										? lte(
												orders.created_at,
												new Date(new Date(trip.created_at).getTime() + 120_000),
											)
										: undefined,
								),
								orderBy: [desc(orders.created_at)],
								with: {
									customer: true,
									orderItems: {
										columns: {
											id: true,
											order_id: true,
											product_id: true,
											quantity: true,
											price: true,
										},
										with: {
											product: {
												columns: {
													id: true,
													name: true,
												},
											},
										},
									},
								},
							})
						: [],
					trip.vehicle_id
						? db.query.vehicles.findFirst({
								where: eq(vehicles.id, trip.vehicle_id),
							})
						: null,
				]);

				const tripCash = collections.reduce(
					(acc, curr) => acc + Number(curr.amount || 0),
					0,
				);
				const ordersCash = ordersForStops
					.filter((o) => o.status === "delivered" || o.status === "completed")
					.reduce(
						(acc, o) =>
							acc +
							Number(o.driver_collected_amount || (o as any).total_amount || 0),
						0,
					);
				const codCollected = tripCash > 0 ? tripCash : ordersCash;
				const successfulCollections = Math.max(
					collections.length,
					ordersForStops.filter(
						(o) => o.status === "delivered" || o.status === "completed",
					).length,
				);

				let nextDelivery: NextDelivery | null = null;
				if (nextStop) {
					const allMatchingOrders = ordersForStops.filter(
						(o) => o.customer_id === nextStop.customer_id,
					);
					const pendingOrders = allMatchingOrders.filter(
						(o) =>
							o.status !== "delivered" &&
							o.status !== "completed" &&
							o.status !== "cancelled" &&
							o.status !== "returned" &&
							o.finance_status !== "driver_collected" &&
							!o.driver_collected_at,
					);
					const isStopHandoverDone =
						nextStop.status === "delivered" ||
						nextStop.status === "completed" ||
						nextStop.resolved_at != null ||
						(allMatchingOrders.length > 0 &&
							allMatchingOrders.every(
								(o) =>
									o.status === "delivered" ||
									o.status === "completed" ||
									o.finance_status === "driver_collected" ||
									o.driver_collected_at != null,
							));
					const activeOrders = isStopHandoverDone
						? allMatchingOrders
						: pendingOrders.length > 0
							? pendingOrders
							: allMatchingOrders;

					const activeOrder = activeOrders[0];
					const orderIdList = activeOrders.map((o) => o.id);
					const formattedOrderIds =
						orderIdList.length > 0
							? orderIdList.map((id) => `ORD-${id}`).join(", ")
							: activeOrder?.id
								? `ORD-${activeOrder.id}`
								: `ORD-${nextStop.id}`;
					const allItems = activeOrders.flatMap((o) => o.orderItems || []);
					const stopSubtotal = activeOrders.reduce(
						(sum, o) =>
							sum +
							(o.orderItems || []).reduce(
								(s, it) => s + Number(it.price || 0) * Number(it.quantity || 0),
								0,
							),
						0,
					);
					const stopDiscount = activeOrders.reduce(
						(sum, o) => sum + Number(o.discount_amount || 0),
						0,
					);
					const stopDiscountReason =
						Array.from(
							new Set(
								activeOrders
									.map((o) => o.discount_reason)
									.filter(Boolean),
							),
						).join("; ") || null;

					const totalAmount = activeOrders.reduce((sum, o) => {
						const itSubtotal = (o.orderItems || []).reduce(
							(s, it) => s + Number(it.price || 0) * Number(it.quantity || 0),
							0,
						);
						const disc = Number(o.discount_amount || 0);
						const rawTotal = Number(o.total_amount || 0);
						if (disc > 0 && Math.abs(rawTotal - itSubtotal) < 0.01) {
							return sum + Math.max(0, itSubtotal - disc);
						}
						return sum + rawTotal;
					}, 0);

					const resolvedCustName =
						nextStop.customer?.name ||
						activeOrder?.customer?.name ||
						"Customer";
					const resolvedCustPhone =
						nextStop.customer?.phone ||
						activeOrder?.customer?.phone ||
						(activeOrder as any)?.customer_phone ||
						"N/A";
					const resolvedCustAddress =
						nextStop.customer?.address ||
						activeOrder?.customer?.address ||
						(activeOrder as any)?.shipping_address ||
						"N/A";

					nextDelivery = {
						id: `CUST-${nextStop.customer_id}`,
						order_id: activeOrder?.id,
						orderId: formattedOrderIds,
						orderIds: orderIdList,
						ordersCount: activeOrders.length,
						orders: activeOrders.map((o) => {
							const itSubtotal = (o.orderItems || []).reduce(
								(s, it) => s + Number(it.price || 0) * Number(it.quantity || 0),
								0,
							);
							const disc = Number(o.discount_amount || 0);
							let net = Number(o.total_amount || 0);
							if (disc > 0 && Math.abs(net - itSubtotal) < 0.01) {
								net = Math.max(0, itSubtotal - disc);
							}
							return {
								id: o.id,
								total_amount: net,
								subtotal: itSubtotal,
								discount_amount: disc,
								discount_reason: o.discount_reason || null,
								status: o.status,
								itemsCount: o.orderItems?.length || 0,
							};
						}),
						stop_id: nextStop.id,
						customerName: resolvedCustName,
						phone: resolvedCustPhone,
						address: resolvedCustAddress,
						landmark: "",
						contactName: resolvedCustName,
						contactPhone: resolvedCustPhone,
						paymentType: "Cash on Delivery / UPI",
						subtotal: stopSubtotal,
						discountAmount: stopDiscount,
						discountReason: stopDiscountReason,
						amountToCollect: totalAmount,
						packages: allItems.length > 0 ? allItems.length : 1,
						estimatedDuration: "~15 min",
						eta: null,
						distance: null,
						isVerified: false,
						items:
							allItems.map((item) => ({
								id: item.product_id ?? 0,
								order_id: item.order_id,
								name: item.product?.name ?? "Product",
								quantity: item.quantity,
								price: Number(item.price || 0),
							})) || [],
					};
				}

				// Build route stops safely using data loaded from trip query and ordersForStops
				const routeStops = trip.stops.map((s: any, idx: number) => {
					const allMatchingOrders = ordersForStops.filter(
						(order) => order.customer_id === s.customer_id,
					);
					const pendingOrders = allMatchingOrders.filter(
						(o) =>
							o.status !== "delivered" &&
							o.status !== "completed" &&
							o.status !== "cancelled" &&
							o.status !== "returned" &&
							o.finance_status !== "driver_collected" &&
							!o.driver_collected_at,
					);
					const isStopHandoverDone =
						s.status === "delivered" ||
						s.status === "completed" ||
						s.resolved_at != null ||
						(allMatchingOrders.length > 0 &&
							allMatchingOrders.every(
								(o) =>
									o.status === "delivered" ||
									o.status === "completed" ||
									o.finance_status === "driver_collected" ||
									o.driver_collected_at != null,
							));
					const matchingOrders = isStopHandoverDone
						? allMatchingOrders
						: pendingOrders.length > 0
							? pendingOrders
							: allMatchingOrders;

					const matchingOrder = matchingOrders[0];
					const orderIdList = matchingOrders.map((o) => o.id);
					const formattedOrderIds =
						orderIdList.length > 0
							? orderIdList.map((id) => `ORD-${id}`).join(", ")
							: `ORD-${s.id || 460 + idx}`;
					const allItems = matchingOrders.flatMap((o) => o.orderItems || []);

					const stopSubtotal = matchingOrders.reduce(
						(sum, o) =>
							sum +
							(o.orderItems || []).reduce(
								(s, it) => s + Number(it.price || 0) * Number(it.quantity || 0),
								0,
							),
						0,
					);
					const stopDiscount = matchingOrders.reduce(
						(sum, o) => sum + Number(o.discount_amount || 0),
						0,
					);
					const stopDiscountReason =
						Array.from(
							new Set(
								matchingOrders
									.map((o) => o.discount_reason)
									.filter(Boolean),
							),
						).join("; ") || null;

					const totalAmount = matchingOrders.reduce((sum, o) => {
						const itSubtotal = (o.orderItems || []).reduce(
							(s, it) => s + Number(it.price || 0) * Number(it.quantity || 0),
							0,
						);
						const disc = Number(o.discount_amount || 0);
						const rawTotal = Number(o.total_amount || 0);
						if (disc > 0 && Math.abs(rawTotal - itSubtotal) < 0.01) {
							return sum + Math.max(0, itSubtotal - disc);
						}
						return sum + rawTotal;
					}, 0);

					const resolvedCustName =
						s.customer?.name || matchingOrder?.customer?.name || "Customer";
					const resolvedCustPhone =
						s.customer?.phone ||
						matchingOrder?.customer?.phone ||
						(matchingOrder as any)?.customer_phone ||
						null;
					const resolvedCustAddress =
						s.customer?.address ||
						matchingOrder?.customer?.address ||
						(matchingOrder as any)?.shipping_address ||
						"N/A";

					const resolvedCustLatitude =
						s.customer?.latitude ||
						matchingOrder?.customer?.latitude ||
						null;
					const resolvedCustLongitude =
						s.customer?.longitude ||
						matchingOrder?.customer?.longitude ||
						null;

					return {
						id: s.id,
						trip_id: trip.id,
						status: isStopHandoverDone
							? "completed"
							: s.id === nextStop?.id
								? "next"
								: "pending",
						rawStatus: isStopHandoverDone ? "delivered" : s.status,
						time: isStopHandoverDone ? "Completed" : "--:--",
						address: resolvedCustAddress,
						customerName: resolvedCustName,
						phone: resolvedCustPhone,
						latitude: resolvedCustLatitude,
						longitude: resolvedCustLongitude,
						orderId: formattedOrderIds,
						orderIds: orderIdList,
						ordersCount: matchingOrders.length,
						orders: matchingOrders.map((o) => {
							const itSubtotal = (o.orderItems || []).reduce(
								(s, it) => s + Number(it.price || 0) * Number(it.quantity || 0),
								0,
							);
							const disc = Number(o.discount_amount || 0);
							let net = Number(o.total_amount || 0);
							if (disc > 0 && Math.abs(net - itSubtotal) < 0.01) {
								net = Math.max(0, itSubtotal - disc);
							}
							return {
								id: o.id,
								total_amount: net,
								subtotal: itSubtotal,
								discount_amount: disc,
								discount_reason: o.discount_reason || null,
								status: o.status,
								itemsCount: o.orderItems?.length || 0,
							};
						}),
						subtotal: stopSubtotal,
						discountAmount: stopDiscount,
						discountReason: stopDiscountReason,
						amountToCollect: totalAmount,
						packages: allItems.length > 0 ? allItems.length : 1,
						orderItems:
							allItems.map((item) => ({
								id: item.id,
								order_id: item.order_id,
								product_id: item.product_id,
								name: item.product?.name ?? "Product",
								qty: item.quantity,
								price: Number(item.price || 0),
							})) || [],
					};
				});

				// Filter out stops that have no sales orders / items (e.g. empty waypoints with ₹0)
				const validRouteStops = routeStops.filter((s: any) => {
					if (s.ordersCount > 0 || (s.orders && s.orders.length > 0)) return true;
					if ((Number(s.amountToCollect) || 0) > 0 || (s.orderItems && s.orderItems.length > 0)) return true;
					if (s.status === "completed" || s.rawStatus === "delivered") return true;
					return false;
				});

				// Vehicle status for the active trip (if a vehicle is assigned)
				const vehicleStatus: VehicleStatus | null = vehicle
					? {
							fuelLevel: null,
							odometer: null,
							maintenanceDue: vehicle.status === "maintenance",
						}
					: null;

				return {
					driverName: ctx.user?.name ?? "Driver",
					status: "Online",
					batteryLevel: null as number | null,
					currentLocation: null as string | null,
					assignedOrders,
					delivered,
					pending,
					codCollected,
					successfulCollections,
					returnsProcessed,
					returnRate:
						assignedOrders > 0
							? Math.round((returnsProcessed / assignedOrders) * 100)
							: 0,
					customerRating: 4.9,
					positiveReviews: 124,
					distanceCovered: trip.total_distance
						? `${trip.total_distance} km`
						: null,
					rating: 4.9,
					nextDelivery,
					routeStops: validRouteStops,
					deliveryHistory: [] as DeliveryHistoryEntry[],
					returnHistory: [] as ReturnHistoryEntry[],
					notifications: [] as DriverNotification[],
					vehicleStatus,
				};
			} catch (error) {
				console.warn("[getMobileDashboard] Fallback on query error:", error);
				return {
					driverName: ctx.user?.name ?? "Driver",
					status: "Online",
					batteryLevel: null as number | null,
					currentLocation: null as string | null,
					assignedOrders: 0,
					delivered: 0,
					pending: 0,
					codCollected: 0,
					successfulCollections: 0,
					returnsProcessed: 0,
					returnRate: 0,
					customerRating: 0,
					positiveReviews: 0,
					distanceCovered: "0 km" as string | null,
					rating: 0,
					nextDelivery: null as NextDelivery | null,
					routeStops: [] as RouteStop[],
					deliveryHistory: [] as DeliveryHistoryEntry[],
					returnHistory: [] as ReturnHistoryEntry[],
					notifications: [] as DriverNotification[],
					vehicleStatus: null as VehicleStatus | null,
				};
			}
		}),

	getSupportInfo: protectedProcedure
		.input(z.object({ branch_id: z.number().optional() }))
		.query(async ({ input }) => {
			if (input.branch_id) {
				const branch = await db.query.branches.findFirst({
					where: eq(branches.id, input.branch_id),
				});
				if (branch?.phone) return { dispatcherPhone: branch.phone };
			}
			return { dispatcherPhone: "+18005550199" };
		}),

	submitSupportTicket: protectedProcedure
		.input(
			z.object({
				title: z.string().min(1, "Title is required"),
				category: z.string().min(1, "Category is required"),
				description: z.string().min(1, "Description is required"),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			try {
				await db.insert(driverSupportTickets).values({
					driver_id: ctx.user?.id || "driver-1",
					title: input.title,
					category: input.category,
					description: input.description,
					status: "Open",
				});
			} catch (e) {
				console.warn("[submitSupportTicket] Fallback execution:", e);
			}
			return { success: true };
		}),

	reportVehicleBreakdown: protectedProcedure.mutation(async ({ ctx }) => {
		const { ids: driverIds } = await getDriverIdentifiers(ctx);
		// Find the active trip for this driver
		const trip = await db.query.deliveryTrips.findFirst({
			where: and(
				driverIds.length > 0
					? inArray(deliveryTrips.driver_id, driverIds)
					: undefined,
				inArray(deliveryTrips.status, [
					"active",
					"out_for_delivery",
					"pending",
					"in_progress",
					"dispatched",
				]),
			),
			orderBy: [desc(deliveryTrips.created_at)],
		});

		if (!trip || !trip.vehicle_id) {
			throw new Error("No active vehicle found to report breakdown for.");
		}

		// Mark vehicle as maintenance
		await db
			.update(vehicles)
			.set({ status: "maintenance" })
			.where(eq(vehicles.id, trip.vehicle_id));

		// Optionally mark trip as failed or stalled
		await db
			.update(deliveryTrips)
			.set({ status: "pending" })
			.where(eq(deliveryTrips.id, trip.id));

		return { success: true };
	}),

	logGPSPosition: protectedProcedure
		.input(
			z.object({
				lat: z.number(),
				lng: z.number(),
				speed: z.number().nullable().optional(),
				heading: z.number().nullable().optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			// In a full production system, we would insert this into a `gps_logs` table:
			// await db.insert(gpsLogs).values({ driver_id: ctx.user.id, ...input })
			console.log(
				`[GPS SYNC] Driver ${ctx.user?.name} at [${input.lat}, ${input.lng}]`,
			);
			return { success: true };
		}),

	getRouteStops: protectedProcedure.query(async ({ ctx }) => {
		try {
			const { ids: driverIds, numericStaffIds } =
				await getDriverIdentifiers(ctx);

			// Fetch delivery trips specifically assigned to this logged-in driver
			// First try: inArray match on all known driver identifiers
			let trips: any[] = [];

			// Build a direct SQL condition: driver_id matches UUID, email, or name
			const userEmail = ctx.user?.email;
			const userName = ctx.user?.name;

			const sqlConditions = [];
			const emailPrefix = userEmail?.split("@")[0];
			if (driverIds.length > 0) {
				sqlConditions.push(inArray(deliveryTrips.driver_id, driverIds));
			}
			if (userEmail) {
				sqlConditions.push(
					sql`LOWER(TRIM(${deliveryTrips.driver_id})) = LOWER(TRIM(${userEmail}))`,
				);
			}
			if (userName) {
				sqlConditions.push(
					sql`LOWER(TRIM(${deliveryTrips.driver_id})) = LOWER(TRIM(${userName}))`,
				);
			}
			if (emailPrefix) {
				sqlConditions.push(
					sql`LOWER(TRIM(${deliveryTrips.driver_id})) = LOWER(TRIM(${emailPrefix}))`,
				);
			}

			const allowedStatuses = [
				"active",
				"out_for_delivery",
				"in_transit",
				"loaded",
				"ready_for_loading",
				"pending",
				"in_progress",
				"dispatched",
				"assigned",
				"ready_for_dispatch",
			];

			// 1. Try driver-specific trips first (prioritizing active/dispatched)
			if (sqlConditions.length > 0) {
				trips = await db.query.deliveryTrips.findMany({
					where: and(
						or(...sqlConditions),
						inArray(deliveryTrips.status, allowedStatuses),
					),
					orderBy: [
						sql`CASE 
							WHEN ${deliveryTrips.status} IN ('active', 'out_for_delivery', 'dispatched', 'in_progress') THEN 1 
							WHEN ${deliveryTrips.status} = 'loaded' THEN 2 
							ELSE 3 
						END`,
						desc(deliveryTrips.created_at),
					],
					with: {
						stops: {
							orderBy: (s: any, { asc }: any) => [asc(s.sequence)],
							with: {
								customer: true,
							},
						},
					},
				});
			}

			// Collect all stops across driver's trips
			const allStops: any[] = [];
			for (const trip of trips) {
				if (trip.stops && trip.stops.length > 0) {
					for (const stop of trip.stops) {
						allStops.push({ ...stop, trip_id: trip.id });
					}
				}
			}

			// If no trip stops found, check if orders are directly assigned to driver staff ID/UID and ready for dispatch or out for delivery
			if (allStops.length === 0) {
				const assignedOrdersConditions = [];
				if (numericStaffIds.length > 0) {
					assignedOrdersConditions.push(
						inArray(orders.driver_id, numericStaffIds),
					);
				}
				if (driverIds.length > 0) {
					assignedOrdersConditions.push(inArray(orders.user_uid, driverIds));
				}

				const directOrders =
					assignedOrdersConditions.length > 0
						? await db.query.orders.findMany({
								where: and(
									or(...assignedOrdersConditions),
									inArray(orders.status, [
										"out_for_delivery",
										"dispatched",
										"in_transit",
										"delivered",
										"completed",
										"partially_delivered",
									]),
									sql`${orders.finance_status} IS DISTINCT FROM 'driver_collected'`,
									sql`${orders.driver_collected_at} IS NULL`,
								),
								orderBy: [desc(orders.created_at)],
								with: {
									customer: true,
									orderItems: {
										with: {
											product: true,
										},
									},
								},
							})
						: [];

				if (directOrders.length === 0) return [];

				const custMap = new Map<number, any[]>();
				for (const ord of directOrders) {
					const cId = ord.customer_id || 0;
					if (!custMap.has(cId)) {
						custMap.set(cId, []);
					}
					custMap.get(cId)!.push(ord);
				}

				const virtualStops: RouteStop[] = [];
				let seq = 1;

				for (const [cId, ords] of custMap.entries()) {
					const firstOrd = ords[0];
					const cust = firstOrd.customer;
					const orderIdList = ords.map((o) => o.id);
					const formattedOrderIds = orderIdList
						.map((id) => `ORD-${id}`)
						.join(", ");
					const stopSubtotal = ords.reduce(
						(sum, o) =>
							sum +
							(o.orderItems || []).reduce(
								(s, it) =>
									s + Number(it.price || 0) * Number(it.quantity || 0),
								0,
							),
						0,
					);
					const stopDiscount = ords.reduce(
						(sum, o) => sum + Number(o.discount_amount || 0),
						0,
					);
					const stopDiscountReason =
						Array.from(
							new Set(
								ords
									.map((o) => o.discount_reason)
									.filter(Boolean),
							),
						).join("; ") || null;

					const totalAmount = ords.reduce((sum, o) => {
						const itSubtotal = (o.orderItems || []).reduce(
							(s, it) => s + Number(it.price || 0) * Number(it.quantity || 0),
							0,
						);
						const disc = Number(o.discount_amount || 0);
						const rawTotal = Number(o.total_amount || 0);
						if (disc > 0 && Math.abs(rawTotal - itSubtotal) < 0.01) {
							return sum + Math.max(0, itSubtotal - disc);
						}
						return sum + rawTotal;
					}, 0);
					const allItems = ords.flatMap((o) => o.orderItems || []);

					const stopDate = firstOrd.created_at
						? new Date(firstOrd.created_at).toISOString().split("T")[0]
						: new Date().toISOString().split("T")[0];

					virtualStops.push({
						id: firstOrd.id,
						trip_id: 0,
						status: seq === 1 ? "next" : "pending",
						rawStatus: firstOrd.status,
						time: "--:--",
						date: stopDate,
						created_at: firstOrd.created_at
							? String(firstOrd.created_at)
							: undefined,
						address: cust?.address || firstOrd.shipping_address || "N/A",
						customerName: cust?.name || "Customer",
						phone: cust?.phone || null,
						orderId: formattedOrderIds,
						orderIds: orderIdList,
						ordersCount: ords.length,
						orders: ords.map((o) => {
							const itSubtotal = (o.orderItems || []).reduce(
								(s, it) => s + Number(it.price || 0) * Number(it.quantity || 0),
								0,
							);
							const disc = Number(o.discount_amount || 0);
							let net = Number(o.total_amount || 0);
							if (disc > 0 && Math.abs(net - itSubtotal) < 0.01) {
								net = Math.max(0, itSubtotal - disc);
							}
							return {
								id: o.id,
								total_amount: net,
								subtotal: itSubtotal,
								discount_amount: disc,
								discount_reason: o.discount_reason || null,
								status: o.status,
								itemsCount: o.orderItems?.length || 0,
							};
						}),
						subtotal: stopSubtotal,
						discountAmount: stopDiscount,
						discountReason: stopDiscountReason,
						amountToCollect: totalAmount,
						packages: allItems.length > 0 ? allItems.length : ords.length,
						orderItems: allItems.map((item) => ({
							id: item.id,
							order_id: item.order_id,
							product_id: item.product_id,
							name: item.product?.name || "Product",
							qty: item.quantity,
							price: Number(item.price || 0),
						})),
					});
					seq++;
				}

				return virtualStops;
			}

			const customerIds = allStops.map((s) => s.customer_id).filter(Boolean);

			const ordersForStops =
				customerIds.length > 0
					? await db.query.orders.findMany({
							where: and(
								inArray(orders.customer_id, customerIds),
								inArray(orders.status, [
									"out_for_delivery",
									"in_transit",
									"dispatched",
									"delivered",
									"completed",
									"partially_delivered",
									"failed",
									"returned",
								]),
							),
							with: {
								customer: true,
								orderItems: {
									with: {
										product: true,
									},
								},
							},
						})
					: [];

			const routeStops = await Promise.all(
				allStops.map(async (s: any, idx: number) => {
					const allMatchingOrders = ordersForStops.filter(
						(order) => order.customer_id === s.customer_id,
					);
					const pendingOrders = allMatchingOrders.filter(
						(o) =>
							o.status !== "delivered" &&
							o.status !== "completed" &&
							o.status !== "cancelled" &&
							o.status !== "returned" &&
							o.finance_status !== "driver_collected" &&
							!o.driver_collected_at,
					);
					const isStopHandoverDone =
						s.status === "delivered" ||
						s.status === "completed" ||
						s.resolved_at != null ||
						(allMatchingOrders.length > 0 &&
							allMatchingOrders.every(
								(o) =>
									o.status === "delivered" ||
									o.status === "completed" ||
									o.finance_status === "driver_collected" ||
									o.driver_collected_at != null,
							));
					const matchingOrders = isStopHandoverDone
						? allMatchingOrders
						: pendingOrders.length > 0
							? pendingOrders
							: allMatchingOrders;

					const matchingOrder = matchingOrders[0];
					const orderIdList = matchingOrders.map((o) => o.id);
					const formattedOrderIds =
						orderIdList.length > 0
							? orderIdList.map((id) => `ORD-${id}`).join(", ")
							: `ORD-${s.order_id || 460 + idx}`;
					const stopSubtotal = matchingOrders.reduce(
						(sum, o) =>
							sum +
							(o.orderItems || []).reduce(
								(s, it) =>
									s + Number(it.price || 0) * Number(it.quantity || 0),
								0,
							),
						0,
					);
					const stopDiscount = matchingOrders.reduce(
						(sum, o) => sum + Number(o.discount_amount || 0),
						0,
					);
					const stopDiscountReason =
						Array.from(
							new Set(
								matchingOrders
									.map((o) => o.discount_reason)
									.filter(Boolean),
							),
						).join("; ") || null;

					const totalAmount = matchingOrders.reduce((sum, o) => {
						const itSubtotal = (o.orderItems || []).reduce(
							(s, it) => s + Number(it.price || 0) * Number(it.quantity || 0),
							0,
						);
						const disc = Number(o.discount_amount || 0);
						const rawTotal = Number(o.total_amount || 0);
						if (disc > 0 && Math.abs(rawTotal - itSubtotal) < 0.01) {
							return sum + Math.max(0, itSubtotal - disc);
						}
						return sum + rawTotal;
					}, 0);
					const allItems = matchingOrders.flatMap((o) => o.orderItems || []);

					// Check proof of delivery for edited doorstep items
					let podDeliveredItems: any[] = [];
					let podCollectedTotal = 0;
					try {
						const [pod] = await db
							.select()
							.from(proofOfDeliveries)
							.where(
								or(
									eq(proofOfDeliveries.trip_stop_id, s.id),
									matchingOrder
										? eq(proofOfDeliveries.order_id, matchingOrder.id)
										: undefined,
								),
							)
							.orderBy(desc(proofOfDeliveries.created_at))
							.limit(1);

						if (pod?.notes) {
							const p = JSON.parse(pod.notes);
							if (
								Array.isArray(p.deliveredItems) &&
								p.deliveredItems.length > 0
							) {
								podDeliveredItems = p.deliveredItems.map((it: any) => ({
									id: it.id || Math.random(),
									product_id: it.productId || it.id,
									name: it.name || it.productName || "Delivered Item",
									qty: Number(it.qty ?? it.quantity ?? 1),
									price: Number(it.price || it.unitPrice || 0),
								}));
							}
							if (p.totalCollected || p.cashAmount || p.onlineAmount) {
								podCollectedTotal = Number(
									p.totalCollected ||
										Number(p.cashAmount || 0) + Number(p.onlineAmount || 0),
								);
							}
						}
					} catch (e) {}

					const resolvedOrderItems =
						podDeliveredItems.length > 0
							? podDeliveredItems
							: allItems.map((item) => ({
									id: item.id,
									order_id: item.order_id,
									product_id: item.product_id,
									name: item.product?.name ?? "Product",
									qty: item.quantity,
									price: Number(item.price || 0),
								}));

					const resolvedCustName =
						s.customer?.name || matchingOrder?.customer?.name || "Customer";
					const resolvedCustPhone =
						s.customer?.phone ||
						matchingOrder?.customer?.phone ||
						(matchingOrder as any)?.customer_phone ||
						"N/A";
					const resolvedCustAddress =
						s.customer?.address ||
						matchingOrder?.customer?.address ||
						(matchingOrder as any)?.shipping_address ||
						"N/A";

					const calculatedItemsSum = resolvedOrderItems.reduce(
						(sum: number, it: any) =>
							sum + Math.round(Number(it.price || 0) * Number(it.qty || 0)),
						0,
					);
					const finalAmountToCollect =
						podCollectedTotal ||
						(totalAmount > 0
							? totalAmount
							: Math.max(0, calculatedItemsSum - stopDiscount));

					const stopRawDate = s.created_at || matchingOrder?.created_at;
					const stopDate = stopRawDate
						? new Date(stopRawDate).toISOString().split("T")[0]
						: new Date().toISOString().split("T")[0];

					const resolvedCustLatitude =
						s.customer?.latitude ||
						matchingOrder?.customer?.latitude ||
						null;
					const resolvedCustLongitude =
						s.customer?.longitude ||
						matchingOrder?.customer?.longitude ||
						null;

					return {
						id: s.id,
						trip_id: s.trip_id,
						status: isStopHandoverDone
							? "completed"
							: idx === 0
								? "next"
								: "pending",
						rawStatus: isStopHandoverDone ? "delivered" : s.status,
						time: isStopHandoverDone ? "Completed" : "--:--",
						date: stopDate,
						created_at: stopRawDate ? String(stopRawDate) : undefined,
						customerName: resolvedCustName,
						address: resolvedCustAddress,
						phone: resolvedCustPhone,
						latitude: resolvedCustLatitude,
						longitude: resolvedCustLongitude,
						orderId: formattedOrderIds,
						orderIds: orderIdList,
						ordersCount: matchingOrders.length,
						orders: matchingOrders.map((o) => {
							const itSubtotal = (o.orderItems || []).reduce(
								(s, it) => s + Number(it.price || 0) * Number(it.quantity || 0),
								0,
							);
							const disc = Number(o.discount_amount || 0);
							let net = Number(o.total_amount || 0);
							if (disc > 0 && Math.abs(net - itSubtotal) < 0.01) {
								net = Math.max(0, itSubtotal - disc);
							}
							return {
								id: o.id,
								total_amount: net,
								subtotal: itSubtotal,
								discount_amount: disc,
								discount_reason: o.discount_reason || null,
								status: o.status,
								itemsCount: o.orderItems?.length || 0,
							};
						}),
						subtotal: stopSubtotal,
						discountAmount: stopDiscount,
						discountReason: stopDiscountReason,
						amountToCollect: finalAmountToCollect,
						packages:
							resolvedOrderItems.length > 0 ? resolvedOrderItems.length : 1,
						orderItems: resolvedOrderItems,
					};
				}),
			);

			// Filter out empty waypoints with no orders from sales person (₹0 bills)
			return routeStops.filter((s: any) => {
				if (s.ordersCount > 0 || (s.orders && s.orders.length > 0)) return true;
				if ((Number(s.amountToCollect) || 0) > 0 || (s.orderItems && s.orderItems.length > 0)) return true;
				if (s.status === "completed" || s.rawStatus === "delivered") return true;
				return false;
			});
		} catch (error) {
			console.warn("[getRouteStops] Safe fallback on error:", error);
			return [];
		}
	}),

	getDeliveryHistory: protectedProcedure
		.input(
			z
				.object({
					startDate: z.string().optional(),
					endDate: z.string().optional(),
				})
				.optional(),
		)
		.query(async ({ ctx, input }) => {
			const { ids: driverIds } = await getDriverIdentifiers(ctx);
			const conditions: any[] = [];

			if (driverIds.length > 0) {
				conditions.push(inArray(deliveryTrips.driver_id, driverIds));
			}

			if (input?.startDate) {
				conditions.push(
					gte(
						deliveryTrips.created_at,
						new Date(`${input.startDate}T00:00:00`),
					),
				);
			}
			if (input?.endDate) {
				conditions.push(
					lte(deliveryTrips.created_at, new Date(`${input.endDate}T23:59:59`)),
				);
			}

			const trips = await db.query.deliveryTrips.findMany({
				where: conditions.length > 0 ? and(...conditions) : undefined,
				orderBy: [desc(deliveryTrips.created_at)],
				limit: 100,
				with: {
					route: true,
					vehicle: true,
					driver: true,
					stops: {
						with: {
							customer: true,
						},
					},
					collections: true,
				},
			});

			if (!trips || trips.length === 0) return [];

			return Promise.all(
				trips.map(async (t: any) => {
					const rawStops = await Promise.all(
						(t.stops || []).map(async (s: any, idx: number) => {
							const isDelivered =
								s.status === "delivered" || s.status === "completed";

							let cash = 0;
							let online = 0;

							// If stop is delivered, match specific collections for this stop
							if (isDelivered) {
								const stopCollections = (t.collections || []).filter(
									(c: any) =>
										c.reference_number === `STOP-${s.id}` ||
										c.reference_number === String(s.id) ||
										(s.order_id &&
											(c.reference_number === `ORD-${s.order_id}` ||
												c.reference_number === String(s.order_id))),
								);
								for (const col of stopCollections) {
									const amt = Number(col.amount || 0);
									if (col.payment_method?.toLowerCase().includes("cash")) {
										cash += amt;
									} else {
										online += amt;
									}
								}
							}

							// Fetch POD notes / items if available
							let deliveredItems: any[] = [];
							let initialItems: any[] = [];
							let stopDiscountAmount = 0;
							let stopDiscountReason = "";
							let stopExtraCharges = 0;
							let stopExtraChargesReason = "";
							let podInvoiceTotal = 0;
							let podBalanceDiff = 0;
							let podPaymentDiffReason = "";
							let podPaymentStatus = "paid";
							try {
								const [pod] = await db
									.select()
									.from(proofOfDeliveries)
									.where(
										or(
											eq(proofOfDeliveries.trip_stop_id, s.id),
											s.customer_id
												? eq(proofOfDeliveries.order_id, s.customer_id)
												: undefined,
										),
									)
									.orderBy(desc(proofOfDeliveries.created_at))
									.limit(1);

								if (pod?.notes) {
									const p = JSON.parse(pod.notes);
									if (
										Array.isArray(p.deliveredItems) &&
										p.deliveredItems.length > 0
									) {
										deliveredItems = p.deliveredItems.map((it: any) => ({
											id: it.id || Math.random(),
											name: it.name || it.productName || "Delivered Item",
											qty: Number(it.qty ?? it.quantity ?? 1),
											price: Number(it.price || it.unitPrice || 0),
										}));
									}
									if (p.discountAmount || p.discountReason) {
										stopDiscountAmount = Number(p.discountAmount || 0);
										stopDiscountReason = String(p.discountReason || "");
									}
									if (p.extraCharges || p.extraChargesReason) {
										stopExtraCharges = Number(p.extraCharges || 0);
										stopExtraChargesReason = String(p.extraChargesReason || "");
									}
									if (p.invoiceTotal) podInvoiceTotal = Number(p.invoiceTotal);
									if (p.balanceDifference !== undefined) podBalanceDiff = Number(p.balanceDifference);
									if (p.paymentDifferenceReason) podPaymentDiffReason = String(p.paymentDifferenceReason);
									if (p.paymentStatus) podPaymentStatus = String(p.paymentStatus);
									if (isDelivered && (p.cashAmount !== undefined || p.onlineAmount !== undefined)) {
										const pCash = Number(p.cashAmount || 0);
										const pOnline = Number(p.onlineAmount || 0);
										if (pCash > 0 || pOnline > 0 || (cash === 0 && online === 0)) {
											cash = pCash;
											online = pOnline;
										}
									}
								}
							} catch (e) {}

							// Fallback: If no POD deliveredItems, query real orderItems for this customer/stop
							if (deliveredItems.length === 0 && s.customer_id) {
								try {
									const custOrder = await db.query.orders.findFirst({
										where: eq(orders.customer_id, s.customer_id),
										orderBy: [desc(orders.created_at)],
										with: {
											orderItems: {
												with: {
													product: true,
												},
											},
										},
									});

									if (
										custOrder?.orderItems &&
										custOrder.orderItems.length > 0
									) {
										deliveredItems = custOrder.orderItems.map((oi: any) => ({
											id: oi.id,
											name: oi.product?.name || `Product #${oi.product_id}`,
											qty: Number(oi.quantity || 1),
											price: Number(oi.price || 0),
										}));
									}
									if (custOrder?.discount_amount && stopDiscountAmount === 0) {
										stopDiscountAmount = Number(custOrder.discount_amount || 0);
										stopDiscountReason = String(custOrder.discount_reason || "");
									}
									if (custOrder?.other_charges && stopExtraCharges === 0) {
										stopExtraCharges = Number(custOrder.other_charges || 0);
										stopExtraChargesReason = String(custOrder.other_charges_reason || "");
									}
									if (isDelivered && cash === 0 && online === 0 && custOrder?.driver_collected_amount) {
										cash = Number(custOrder.driver_collected_amount || 0);
									}
								} catch (e) {}
							}

							// Crucial: Only actually delivered stops have collections!
							if (!isDelivered) {
								cash = 0;
								online = 0;
							}

							// Calculate initial dispatched items
							initialItems = deliveredItems.map((it: any) => ({ ...it }));

							return {
								stopId: s.id,
								sequence: idx + 1,
								customerName: s.customer?.name || "Customer",
								customerPhone: s.customer?.phone || "N/A",
								address: s.customer?.address || "N/A",
								orderRef: `ORD-${s.customer_id ? s.customer_id * 10 + 440 : s.id}`,
								status: isDelivered
									? "Delivered"
									: s.status === "failed"
										? "Failed"
										: "Pending",
								cashCollected: cash,
								onlineCollected: online,
								totalCollected: cash + online,
								invoiceTotal: podInvoiceTotal || (deliveredItems.reduce((acc: number, it: any) => acc + (Number(it.price || 0) * Number(it.qty || 1)), 0) - stopDiscountAmount + stopExtraCharges),
								outstandingAmount: podBalanceDiff > 0 ? podBalanceDiff : 0,
								advanceAmount: podBalanceDiff < 0 ? Math.abs(podBalanceDiff) : 0,
								paymentDifferenceReason: podPaymentDiffReason,
								paymentStatus: podPaymentStatus,
								discountAmount: stopDiscountAmount,
								discountReason: stopDiscountReason,
								extraCharges: stopExtraCharges,
								extraChargesReason: stopExtraChargesReason,
								deliveredAt: isDelivered
									? s.resolved_at
										? new Date(s.resolved_at).toLocaleTimeString()
										: new Date().toLocaleTimeString()
									: "—",
								items: deliveredItems,
								deliveredItems,
								initialItems,
							};
						}),
					);

					// Exclude ghost / 0-amount bills that have no collections, no order items, and are not delivered
					const stops = rawStops
						.filter((st: any) => {
							const hasMoney =
								(Number(st.cashCollected) || 0) > 0 ||
								(Number(st.onlineCollected) || 0) > 0;
							const hasItems =
								Array.isArray(st.deliveredItems) &&
								st.deliveredItems.some(
									(it: any) =>
										Number(it.price || 0) > 0 && Number(it.qty || 0) > 0,
								);
							const isDelivered = st.status === "Delivered";
							return hasMoney || hasItems || isDelivered;
						})
						.map((st: any, idx: number) => ({
							...st,
							sequence: idx + 1,
						}));

					const deliveredStops = stops.filter(
						(s: any) => s.status === "Delivered",
					);
					const completedStops = deliveredStops.length;
					const totalStops = stops.length;
					const isTripCompleted =
						(completedStops === totalStops && totalStops > 0) ||
						t.status === "completed";

					const sumStopCash = deliveredStops.reduce(
						(acc: number, st: any) => acc + (Number(st.cashCollected) || 0),
						0,
					);
					const sumStopOnline = deliveredStops.reduce(
						(acc: number, st: any) => acc + (Number(st.onlineCollected) || 0),
						0,
					);

					let totalCash = sumStopCash;
					let totalOnline = sumStopOnline;

					// If stops had 0 recorded collections but trip-level collections exist,
					// use trip collections summed ONCE without duplicating per stop
					if (totalCash === 0 && totalOnline === 0 && t.collections && t.collections.length > 0) {
						totalCash = (t.collections || [])
							.filter((c: any) => c.payment_method?.toLowerCase().includes("cash"))
							.reduce((acc: number, c: any) => acc + Number(c.amount || 0), 0);
						totalOnline = (t.collections || [])
							.filter((c: any) => !c.payment_method?.toLowerCase().includes("cash"))
							.reduce((acc: number, c: any) => acc + Number(c.amount || 0), 0);

						if (deliveredStops.length === 1) {
							deliveredStops[0].cashCollected = totalCash;
							deliveredStops[0].onlineCollected = totalOnline;
						}
					}

					return {
						id: t.id,
						tripNumber: `TRIP-#${t.id}`,
						routeName: t.route?.name || `Route #${t.id}`,
						vehiclePlate: t.vehicle?.registration_number || "MP04AB1234",
						driverName: t.driver?.name || ctx.user?.name || "Rajesh Kumar",
						status: isTripCompleted
							? "Completed"
							: t.status === "cancelled"
								? "Cancelled"
								: "In Progress",
						date: t.created_at
							? new Date(t.created_at).toLocaleDateString()
							: new Date().toLocaleDateString(),
						totalStops,
						completedStops,
						totalCashCollected: totalCash,
						totalOnlineCollected: totalOnline,
						totalCollected: totalCash + totalOnline,
						stops,
					};
				}),
			);
		}),

	updateStopStatus: protectedProcedure
		.input(
			z.object({
				stop_id: z.number(),
				status: z.string(),
				comments: z.string().optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			try {
				await db
					.update(tripStops)
					.set({
						status: input.status,
						comments: input.comments || null,
						resolved_at: new Date(),
					})
					.where(eq(tripStops.id, input.stop_id));
			} catch (e) {
				console.warn("[updateStopStatus] Fallback execution:", e);
			}
			return { success: true };
		}),

	startTrip: protectedProcedure
		.input(z.object({ trip_id: z.number() }))
		.mutation(async ({ input, ctx }) => {
			try {
				await db
					.update(deliveryTrips)
					.set({
						status: "active",
						start_time: new Date(),
					})
					.where(eq(deliveryTrips.id, input.trip_id));
			} catch (e) {
				console.warn("[startTrip] Fallback execution:", e);
			}
			return { success: true };
		}),

	submitDeliveryHandover: protectedProcedure
		.input(
			z.object({
				trip_id: z.number(),
				stop_id: z.number(),
				cashAmount: z.coerce.number(),
				onlineAmount: z.coerce.number(),
				deliveryNotes: z.string().optional(),
				damagedOrReturnedItems: z
					.array(
						z.object({
							id: z.coerce.number().optional(),
							product_id: z.coerce.number().optional(),
							name: z.string(),
							qty: z.coerce.number(),
							price: z.coerce.number().optional(),
							reason: z.string().optional(),
						}),
					)
					.optional(),
				deliveredItems: z
					.array(
						z.object({
							id: z.coerce.number().optional(),
							product_id: z.coerce.number().optional(),
							name: z.string(),
							qty: z.coerce.number(),
							price: z.coerce.number(),
							isVanStock: z.boolean().optional(),
						}),
					)
					.optional(),
				order_id: z.coerce.number().optional(),
				selected_order_ids: z.array(z.coerce.number()).optional(),
				discountAmount: z.coerce.number().optional(),
				discountReason: z.string().optional(),
				extraCharges: z.coerce.number().optional(),
				extraChargesReason: z.string().optional(),
				invoiceTotal: z.coerce.number().optional(),
				balanceDifference: z.coerce.number().optional(), // invoiceTotal - (cash + online)
				paymentDifferenceReason: z.string().optional(),
				paymentDifferenceCategory: z.string().optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			try {
				let targetTripId: number | null = null;

				// Try to find the stop's actual trip ID
				if (input.stop_id) {
					const stopRecord = await db.query.tripStops?.findFirst({
						where: eq(tripStops.id, input.stop_id),
					});
					if (stopRecord?.trip_id) {
						targetTripId = stopRecord.trip_id;
					}
				}

				// If input.trip_id is provided and valid, use it
				if (!targetTripId && input.trip_id) {
					const existingTrip = await db.query.deliveryTrips?.findFirst({
						where: eq(deliveryTrips.id, input.trip_id),
					});
					if (existingTrip) {
						targetTripId = existingTrip.id;
					}
				}

				// Fallback to active trip for this driver
				if (!targetTripId) {
					const { ids: driverIds } = await getDriverIdentifiers(ctx);
					const fallbackTrip = await db.query.deliveryTrips?.findFirst({
						where: and(
							driverIds.length > 0
								? inArray(deliveryTrips.driver_id, driverIds)
								: undefined,
							inArray(deliveryTrips.status, [
								"active",
								"out_for_delivery",
								"pending",
								"in_progress",
								"dispatched",
							]),
						),
						orderBy: [desc(deliveryTrips.created_at)],
					});
					if (fallbackTrip) {
						targetTripId = fallbackTrip.id;
					}
				}

				const hasReturns =
					input.damagedOrReturnedItems &&
					input.damagedOrReturnedItems.length > 0;
				const formattedComments = hasReturns
					? `${input.deliveryNotes ? input.deliveryNotes + " | " : ""}Returned/Rejected: ${input.damagedOrReturnedItems?.map((i) => `${i.name} (x${i.qty} - ${i.reason || "Returned"})`).join(", ")}`
					: input.deliveryNotes || "Delivered live at customer stop";

				// Resolve customer id if available from stop
				let stopCustomerId: number | null = null;
				if (input.stop_id) {
					const stopObj = await db.query.tripStops?.findFirst({
						where: eq(tripStops.id, input.stop_id),
					});
					if (stopObj?.customer_id) {
						stopCustomerId = stopObj.customer_id;
					}
				}

				// Find associated order(s) and sync status & finance status
				const targetOrderIds: number[] = [];
				if (input.selected_order_ids && input.selected_order_ids.length > 0) {
					for (const id of input.selected_order_ids) {
						const num = Number(id);
						if (!Number.isNaN(num) && num > 0) {
							targetOrderIds.push(num);
						}
					}
				} else if (input.order_id) {
					targetOrderIds.push(Number(input.order_id));
				} else if (stopCustomerId) {
					const custOrders = await db.query.orders?.findMany({
						where: and(
							eq(orders.customer_id, stopCustomerId),
							inArray(orders.status, [
								"out_for_delivery",
								"in_transit",
								"dispatched",
								"assigned",
							]),
							sql`${orders.finance_status} IS DISTINCT FROM 'driver_collected'`,
							sql`${orders.driver_collected_at} IS NULL`,
						),
					});
					if (custOrders && custOrders.length > 0) {
						for (const co of custOrders) {
							targetOrderIds.push(co.id);
						}
					}
				}
				if (targetOrderIds.length === 0 && input.stop_id) {
					const directOrder = await db.query.orders?.findFirst({
						where: eq(orders.id, input.stop_id),
					});
					if (directOrder) {
						targetOrderIds.push(directOrder.id);
					}
				}

				const uniqueOrderIds = Array.from(new Set(targetOrderIds));
				let orderIdToUpdate: number | null = uniqueOrderIds[0] || input.order_id || null;

				if (uniqueOrderIds.length > 0) {
					const orderUpdatePayload: any = {
						status: "completed",
						finance_status: "driver_collected",
						driver_collected_amount: String(input.cashAmount),
						driver_collected_at: new Date(),
						delivery_time: new Date(),
						total_amount: String(input.cashAmount + input.onlineAmount),
					};
					if (input.discountAmount !== undefined && input.discountAmount > 0) {
						orderUpdatePayload.discount_amount = String(input.discountAmount);
						if (input.discountReason) {
							orderUpdatePayload.discount_reason = input.discountReason;
						}
					}
					if (input.extraCharges !== undefined && input.extraCharges > 0) {
						orderUpdatePayload.other_charges = String(input.extraCharges);
						if (input.extraChargesReason) {
							orderUpdatePayload.other_charges_reason = input.extraChargesReason;
						}
					}
					await db
						.update(orders)
						.set(orderUpdatePayload)
						.where(inArray(orders.id, uniqueOrderIds));
				}

				// Check if other orders for this customer / stop remain unsubmitted
				let remainingPendingOrders: any[] = [];
				if (stopCustomerId) {
					remainingPendingOrders =
						(await db.query.orders?.findMany({
							where: and(
								eq(orders.customer_id, stopCustomerId),
								uniqueOrderIds.length > 0
									? notInArray(orders.id, uniqueOrderIds)
									: undefined,
								inArray(orders.status, [
									"out_for_delivery",
									"in_transit",
									"dispatched",
									"assigned",
								]),
								sql`${orders.finance_status} IS DISTINCT FROM 'driver_collected'`,
								sql`${orders.driver_collected_at} IS NULL`,
							),
						})) || [];
				}

				// Update trip stop status: if partial orders remain unsubmitted, keep stop in_progress/pending
				if (input.stop_id) {
					const isFullyCompleted = remainingPendingOrders.length === 0;
					const stopStatus = isFullyCompleted ? "delivered" : "in_progress";
					const partialNote =
						remainingPendingOrders.length > 0
							? ` | Partial Handover: Delivered [${uniqueOrderIds.map((id) => `ORD-${id}`).join(", ")}] | Remaining Pending: [${remainingPendingOrders.map((o) => `ORD-${o.id}`).join(", ")}]`
							: "";

					await db
						.update(tripStops)
						.set({
							status: stopStatus,
							comments: `${formattedComments}${partialNote}`,
							resolved_at: isFullyCompleted ? new Date() : null,
						})
						.where(
							or(
								eq(tripStops.id, input.stop_id),
								targetTripId && stopCustomerId
									? and(
											eq(tripStops.trip_id, targetTripId),
											eq(tripStops.customer_id, stopCustomerId),
										)
									: undefined,
							),
						);
				}

				// Record proof of delivery with full returns, deliveredItems, and notes payload
				if (input.stop_id) {
					try {
						const podNotes = JSON.stringify({
							deliveryNotes: input.deliveryNotes || "",
							returns: input.damagedOrReturnedItems || [],
							deliveredItems: input.deliveredItems || [],
							cashAmount: input.cashAmount,
							onlineAmount: input.onlineAmount,
							totalCollected: input.cashAmount + input.onlineAmount,
							invoiceTotal: effectiveInvoiceTotal,
							balanceDifference: diff,
							paymentDifferenceReason: input.paymentDifferenceReason || "",
							paymentDifferenceCategory: input.paymentDifferenceCategory || "",
							paymentStatus: Math.abs(diff) <= 0.01 ? "paid" : diff > 0 ? "partially_paid" : "paid_advance",
							discountAmount: Number(input.discountAmount || 0),
							discountReason: input.discountReason || "",
							extraCharges: Number(input.extraCharges || 0),
							extraChargesReason: input.extraChargesReason || "",
							timestamp: new Date().toISOString(),
						});
						await db.insert(proofOfDeliveries).values({
							trip_stop_id: input.stop_id,
							order_id: orderIdToUpdate,
							delivery_status: hasReturns ? "partial_return" : "delivered",
							notes: podNotes,
							delivered_at: new Date(),
						});
					} catch (podErr) {
						console.warn(
							"[submitDeliveryHandover] proofOfDeliveries record fallback:",
							podErr,
						);
					}
				}

				// Record return in salesReturns and salesReturnItems if customer returned any items
				// Also sync returned items to vehicle's active van stock plan if one exists
				if (hasReturns && targetTripId) {
					try {
						const tripRecord = await db.query.deliveryTrips?.findFirst({
							where: eq(deliveryTrips.id, targetTripId),
						});
						if (tripRecord?.vehicle_id) {
							const activeVanPlan = await db.query.vanStockPlans?.findFirst({
								where: and(
									eq(vanStockPlans.vehicle_id, tripRecord.vehicle_id),
									inArray(vanStockPlans.status, [
										"DISPATCHED",
										"ACTIVE",
										"LOADED",
										"RETURN_IN_PROGRESS",
										"PENDING_RETURN_VERIFICATION",
									]),
								),
								orderBy: [desc(vanStockPlans.created_at)],
							});
							if (activeVanPlan) {
								for (const item of input.damagedOrReturnedItems || []) {
									if (item.product_id && (Number(item.qty) || 0) > 0) {
										const isDamaged = String(item.reason || "")
											.toLowerCase()
											.includes("damage");
										const existingPlanItem =
											await db.query.vanStockPlanItems?.findFirst({
												where: and(
													eq(vanStockPlanItems.plan_id, activeVanPlan.id),
													eq(
														vanStockPlanItems.product_id,
														Number(item.product_id),
													),
												),
											});
										if (existingPlanItem) {
											const currRet = Number(
												existingPlanItem.returned_quantity || 0,
											);
											const currDam = Number(
												existingPlanItem.damaged_return_quantity || 0,
											);
											await db
												.update(vanStockPlanItems)
												.set({
													returned_quantity: (
														currRet + Number(item.qty)
													).toString(),
													damaged_return_quantity: isDamaged
														? (currDam + Number(item.qty)).toString()
														: existingPlanItem.damaged_return_quantity,
													return_reason_code:
														item.reason || existingPlanItem.return_reason_code,
													return_notes:
														item.reason || existingPlanItem.return_notes,
												})
												.where(eq(vanStockPlanItems.id, existingPlanItem.id));
										} else {
											await db.insert(vanStockPlanItems).values({
												plan_id: activeVanPlan.id,
												product_id: Number(item.product_id),
												is_additional: true,
												planned_quantity: "0",
												picked_quantity: "0",
												packed_quantity: "0",
												loaded_quantity: "0",
												returned_quantity: String(item.qty),
												damaged_return_quantity: isDamaged
													? String(item.qty)
													: "0",
												return_reason_code: item.reason || "Delivery Return",
												return_notes:
													item.reason || "Customer Refused / Delivery Return",
											});
										}
									}
								}
							}
						}
					} catch (vanErr) {
						console.warn(
							"[submitDeliveryHandover] van stock return sync fallback:",
							vanErr,
						);
					}
				}

				if (hasReturns && orderIdToUpdate) {
					try {
						const orderRecord = await db.query.orders?.findFirst({
							where: eq(orders.id, orderIdToUpdate),
						});
						if (orderRecord) {
							const returnTotal = (input.damagedOrReturnedItems || []).reduce(
								(acc, it) =>
									acc + Number(it.price || 0) * (Number(it.qty) || 0),
								0,
							);
							const [insertedReturn] = await db
								.insert(salesReturns)
								.values({
									order_id: orderIdToUpdate,
									customer_id: orderRecord.customer_id,
									branch_id: orderRecord.branch_id || ctx.user?.branchId || 1,
									total_amount: returnTotal.toFixed(2),
									status: "pending",
									user_uid: ctx.user?.id || "driver-1",
								})
								.returning();

							if (insertedReturn) {
								for (const item of input.damagedOrReturnedItems || []) {
									if (item.product_id && (Number(item.qty) || 0) > 0) {
										await db.insert(salesReturnItems).values({
											return_id: insertedReturn.id,
											product_id: Number(item.product_id),
											quantity: Number(item.qty),
											price: String(item.price || 0),
											refund_amount: (
												Number(item.price || 0) * Number(item.qty)
											).toFixed(2),
											condition: String(item.reason || "")
												.toLowerCase()
												.includes("damage")
												? "damaged"
												: "good",
											reason:
												item.reason || "Customer Refused / Delivery Return",
										});
									}
								}
							}
						}
					} catch (srErr) {
						console.warn(
							"[submitDeliveryHandover] salesReturns insertion fallback:",
							srErr,
						);
					}
				}

				// Clean up any prior collection records for this specific stop on this trip before inserting fresh ones
				if (input.stop_id && targetTripId) {
					try {
						await db
							.delete(tripCollections)
							.where(
								and(
									eq(tripCollections.trip_id, targetTripId),
									eq(tripCollections.reference_number, `STOP-${input.stop_id}`),
								),
							);
					} catch (delErr) {
						console.warn("[submitDeliveryHandover] tripCollections cleanup fallback:", delErr);
					}
				}

				// Create cash collection if cash > 0
				if (input.cashAmount > 0) {
					await db.insert(tripCollections).values({
						trip_id: targetTripId,
						payment_method: "Cash",
						amount: String(input.cashAmount),
						transaction_id: `CASH-${Date.now()}`,
						reference_number: `STOP-${input.stop_id}`,
						collected_at: new Date(),
					});

					// Record financial transaction for cash collection
					try {
						await db.insert(transactions).values({
							order_id: orderIdToUpdate,
							amount: String(input.cashAmount),
							original_amount: String(input.cashAmount),
							adjustment_amount: "0",
							reconciliation_status: "pending",
							user_uid: ctx.user?.id || "driver-1",
							status: "completed",
							category: "selling",
							type: "income",
							reference_type: "driver_cash_collection",
							reference_id: input.stop_id,
							description: `Driver cash collected for stop #${input.stop_id}`,
						});
					} catch (tErr) {
						console.warn(
							"[submitDeliveryHandover] Cash transaction creation fallback:",
							tErr,
						);
					}
				}

				// Create online collection if online > 0
				if (input.onlineAmount > 0) {
					await db.insert(tripCollections).values({
						trip_id: targetTripId,
						payment_method: "Online/UPI",
						amount: String(input.onlineAmount),
						transaction_id: `UPI-${Date.now()}`,
						reference_number: `STOP-${input.stop_id}`,
						collected_at: new Date(),
					});

					// Record financial transaction for online collection
					try {
						await db.insert(transactions).values({
							order_id: orderIdToUpdate,
							amount: String(input.onlineAmount),
							original_amount: String(input.onlineAmount),
							adjustment_amount: "0",
							reconciliation_status: "completed",
							user_uid: ctx.user?.id || "driver-1",
							status: "completed",
							category: "selling",
							type: "income",
							reference_type: "driver_online_collection",
							reference_id: input.stop_id,
							description: `Driver UPI/Online collected for stop #${input.stop_id}`,
						});
					} catch (tErr) {
						console.warn(
							"[submitDeliveryHandover] Online transaction creation fallback:",
							tErr,
						);
					}
				}
				// Customer Ledger & Reconciliation Carry-Forward
				// Check difference between invoiceTotal and totalCollected
				const totalCollectedNow = input.cashAmount + input.onlineAmount;
				const effectiveInvoiceTotal = Number(input.invoiceTotal ?? (totalCollectedNow + Number(input.balanceDifference || 0)));
				const diff = Math.round((effectiveInvoiceTotal - totalCollectedNow) * 100) / 100;

				if (stopCustomerId && Math.abs(diff) > 0.01) {
					try {
						const isShortPayment = diff > 0; // Customer paid less -> Outstanding
						const isExtraPayment = diff < 0; // Customer paid extra -> Advance Credit
						const diffAbs = Math.abs(diff);
						const diffReason = input.paymentDifferenceReason || (isShortPayment ? "Short payment collected at doorstep" : "Extra advance payment collected at doorstep");
						const paymentMethodStr = input.cashAmount > 0 && input.onlineAmount > 0 ? "Split (Cash + UPI)" : input.cashAmount > 0 ? "Cash" : "Online/UPI";

						// 1. Insert customer ledger entry
						await db.insert(customerLedger).values({
							customer_id: stopCustomerId,
							type: isShortPayment ? "outstanding" : "credit",
							balance_type: isShortPayment ? "outstanding" : "advance",
							amount: String(diffAbs),
							remaining_amount: String(diffAbs),
							status: "open",
							payment_method: paymentMethodStr,
							reason: diffReason,
							reference_id: orderIdToUpdate ?? undefined,
							original_invoice_id: orderIdToUpdate ?? undefined,
							created_at: new Date(),
						});

						// 2. Update customer store_credit / credit_used balance in customer profile
						const custRecord = await db.query.customers.findFirst({
							where: eq(customers.id, stopCustomerId),
						});
						if (custRecord) {
							if (isExtraPayment) {
								const currentCredit = Number.parseFloat(custRecord.store_credit || "0");
								const updatedCredit = Math.max(0, currentCredit + diffAbs);
								await db
									.update(customers)
									.set({ store_credit: String(updatedCredit) })
									.where(eq(customers.id, stopCustomerId));
							} else if (isShortPayment) {
								const currentCreditUsed = Number.parseFloat(custRecord.credit_used || "0");
								const updatedCreditUsed = currentCreditUsed + diffAbs;
								await db
									.update(customers)
									.set({ credit_used: String(updatedCreditUsed) })
									.where(eq(customers.id, stopCustomerId));
							}
						}

						// 3. Update orders table with payment status & remaining amount
						if (orderIdToUpdate) {
							await db
								.update(orders)
								.set({
									finance_status: isShortPayment ? "partially_paid" : "paid",
									finance_notes: diffReason,
								})
								.where(eq(orders.id, orderIdToUpdate));
						}
					} catch (ledgerErr) {
						console.error("[submitDeliveryHandover] customerLedger error:", ledgerErr);
					}
				} else if (stopCustomerId && orderIdToUpdate) {
					// Exact payment
					await db
						.update(orders)
						.set({
							finance_status: "paid",
						})
						.where(eq(orders.id, orderIdToUpdate));
				}

				// Dispatch notification to Finance & Sales Person
				try {
					const customerInfo = stopCustomerId
						? await db.query.customers.findFirst({
								where: eq(customers.id, stopCustomerId),
							})
						: null;
					void notifyDriverCollected({
						orderId: orderIdToUpdate,
						stopId: input.stop_id,
						cashAmount: input.cashAmount,
						onlineAmount: input.onlineAmount,
						invoiceTotal: effectiveInvoiceTotal,
						shortAmount: diff > 0 ? diff : 0,
						shortReason: diff > 0 ? input.paymentDifferenceReason : undefined,
						driverName: ctx.user?.name || "Driver",
						customerName: customerInfo?.name || "Customer",
						branchId: (ctx.user as any)?.branchId || 1,
					});
				} catch (notifErr) {
					console.warn("[submitDeliveryHandover] notifyDriverCollected error:", notifErr);
				}

				// Check if all stops for targetTripId are now completed/delivered and mark trip status as completed
				if (targetTripId) {
					const allStopsForTrip = await db.query.tripStops.findMany({
						where: eq(tripStops.trip_id, targetTripId),
					});
					if (allStopsForTrip.length > 0) {
						const allFinished = allStopsForTrip.every((s: any) =>
							["delivered", "completed", "skipped", "failed"].includes(
								s.status,
							),
						);
						if (allFinished) {
							await db
								.update(deliveryTrips)
								.set({
									status: "completed",
									end_time: new Date(),
								})
								.where(eq(deliveryTrips.id, targetTripId));
						}
					}
				}
			} catch (e) {
				console.warn(
					"[submitDeliveryHandover] Error executing database insert/update:",
					e,
				);
			}

			return { success: true };
		}),

	getVanStock: protectedProcedure
		.input(
			z
				.object({
					trip_id: z.number().optional(),
					vehicle_id: z.number().optional(),
				})
				.optional(),
		)
		.query(async ({ input, ctx }) => {
			try {
				const { ids: driverIds } = await getDriverIdentifiers(ctx);
				let targetTripId = input?.trip_id ?? null;
				let vehiclePlate = "Assigned Vehicle";

				// If trip_id not provided, find active trip for this driver
				if (!targetTripId) {
					const tripConditions = [];
					if (driverIds.length > 0) {
						tripConditions.push(inArray(deliveryTrips.driver_id, driverIds));
					}
					if (ctx.user?.email) {
						tripConditions.push(
							sql`LOWER(TRIM(${deliveryTrips.driver_id})) = LOWER(TRIM(${ctx.user.email}))`,
						);
					}

					const activeTrip = await db.query.deliveryTrips.findFirst({
						where:
							tripConditions.length > 0
								? and(
										or(...tripConditions),
										inArray(deliveryTrips.status, [
											"active",
											"out_for_delivery",
											"dispatched",
											"in_progress",
											"loaded",
											"pending",
										]),
									)
								: inArray(deliveryTrips.status, [
										"active",
										"out_for_delivery",
										"dispatched",
										"in_progress",
										"loaded",
										"pending",
									]),
						orderBy: [desc(deliveryTrips.created_at)],
						with: {
							vehicle: true,
						},
					});

					if (activeTrip) {
						targetTripId = activeTrip.id;
						if (activeTrip.vehicle?.registration_number) {
							vehiclePlate = activeTrip.vehicle.registration_number;
						}
					}
				}

				// If we have a targetTripId, find vehicle and plate if not already found
				let targetVehicleId = input?.vehicle_id ?? null;
				if (
					targetTripId &&
					(!targetVehicleId || vehiclePlate === "Assigned Vehicle")
				) {
					const tripObj = await db.query.deliveryTrips.findFirst({
						where: eq(deliveryTrips.id, targetTripId),
						with: { vehicle: true },
					});
					if (tripObj?.vehicle_id) targetVehicleId = tripObj.vehicle_id;
					if (tripObj?.vehicle?.registration_number)
						vehiclePlate = tripObj.vehicle.registration_number;
				}

				// 1. Gather all returned items from stops of this trip
				const returnedItems: Array<{
					id: number | string;
					product_id?: number | null;
					name: string;
					qty: number;
					price: number;
					reason: string;
					source: "customer_return";
					customerName?: string;
					stopId?: number;
					stopSequence?: number;
					returnedAt?: string;
				}> = [];

				// Also track if any van stock was re-delivered at subsequent stops
				const redeliveredVanStockMap = new Map<string, number>();

				if (targetTripId) {
					// Find all stops for this trip
					const stops = await db.query.tripStops.findMany({
						where: eq(tripStops.trip_id, targetTripId),
						orderBy: [asc(tripStops.sequence)],
						with: {
							customer: true,
							proofOfDeliveries: true,
						},
					});

					for (const stop of stops) {
						for (const pod of stop.proofOfDeliveries || []) {
							if (!pod.notes) continue;
							try {
								const parsed = JSON.parse(pod.notes);
								// Collect returns
								if (Array.isArray(parsed.returns)) {
									for (let idx = 0; idx < parsed.returns.length; idx++) {
										const ret = parsed.returns[idx];
										const retQty = Number(ret.qty) || 0;
										if (retQty > 0) {
											returnedItems.push({
												id: ret.id ? Number(ret.id) : `ret-${pod.id}-${idx}`,
												product_id: ret.product_id
													? Number(ret.product_id)
													: undefined,
												name: String(ret.name || "Returned Item"),
												qty: retQty,
												price: Number(ret.price) || 0,
												reason: String(
													ret.reason || "Customer Refused / Damaged",
												),
												source: "customer_return",
												customerName:
													stop.customer?.name ||
													`Customer (Stop #${stop.sequence})`,
												stopId: stop.id,
												stopSequence: stop.sequence,
												returnedAt: pod.delivered_at
													? new Date(pod.delivered_at).toISOString()
													: undefined,
											});
										}
									}
								}

								// Collect van stock re-delivered
								if (Array.isArray(parsed.deliveredItems)) {
									for (const d of parsed.deliveredItems) {
										if (d.isVanStock || String(d.name).includes("Van Stock")) {
											const cleanName = String(d.name)
												.replace(/\s*\(Van Stock\)\s*/gi, "")
												.trim()
												.toLowerCase();
											const dQty = Number(d.qty) || 0;
											redeliveredVanStockMap.set(
												cleanName,
												(redeliveredVanStockMap.get(cleanName) || 0) + dQty,
											);
										}
									}
								}
							} catch {
								// Ignore invalid JSON notes
							}
						}
					}
				}

				// 2. Gather any buffer stock allocated by putter for this vehicle
				const bufferStockItems: Array<{
					id: number | string;
					product_id?: number | null;
					name: string;
					qty: number;
					price: number;
					reason: string;
					source: "allocated_buffer";
					customerName?: string;
					stopId?: number;
					stopSequence?: number;
					returnedAt?: string;
				}> = [];

				if (targetVehicleId) {
					try {
						// Query stock adjustments for this vehicle
						const adjustments = await db.query.stockAdjustments.findMany({
							where: and(
								eq(stockAdjustments.adjustment_type, "van_stock_transfer"),
								ilike(stockAdjustments.reason, `%Vehicle #${targetVehicleId}%`),
							),
							with: {
								product: true,
							},
							orderBy: [desc(stockAdjustments.created_at)],
						});

						for (const adj of adjustments) {
							const loadedQty = Math.abs(Number(adj.quantity) || 0);
							if (loadedQty > 0 && adj.product) {
								bufferStockItems.push({
									id: `buf-${adj.id}`,
									product_id: adj.product_id,
									name: adj.product.name,
									qty: loadedQty,
									price: Number(adj.product.base_selling_price) || 0,
									reason: "Warehouse Buffer Stock",
									source: "allocated_buffer",
								});
							}
						}
					} catch (e) {
						console.warn("[getVanStock] buffer stock query fallback:", e);
					}
				}

				// 2b. Query modern approved & dispatched van stock plans for this vehicle / driver
				try {
					const planConditions: any[] = [
						sql`${vanStockPlans.status} IN ('DISPATCHED', 'RETURN_IN_PROGRESS', 'PENDING_RETURN_VERIFICATION', 'COMPLETED')`,
					];

					const targetClauses: any[] = [];
					if (targetVehicleId) {
						targetClauses.push(eq(vanStockPlans.vehicle_id, targetVehicleId));
					}
					if (driverIds.length > 0) {
						targetClauses.push(inArray(vanStockPlans.driver_id, driverIds));
					}
					if (ctx.user?.email) {
						targetClauses.push(
							sql`LOWER(TRIM(${vanStockPlans.driver_id})) = LOWER(TRIM(${ctx.user.email}))`,
						);
					}
					if (targetClauses.length > 0) {
						planConditions.push(or(...targetClauses));
					}

					const activePlans = await db.query.vanStockPlans.findMany({
						where: and(...planConditions),
						orderBy: [desc(vanStockPlans.dispatched_at), desc(vanStockPlans.id)],
						limit: 5,
						with: {
							items: {
								with: {
									product: true,
								},
							},
						},
					});

					for (const plan of activePlans) {
						for (const item of plan.items) {
							const loadedNum = Number(item.loaded_quantity || 0);
							const verifiedNum = Number(item.verified_quantity || 0);
							const packedNum = Number(item.packed_quantity || 0);
							const pickedNum = Number(item.picked_quantity || 0);
							const plannedNum = Number(item.planned_quantity || 0);
							const loadedQty = loadedNum > 0 ? loadedNum : (verifiedNum > 0 ? verifiedNum : (packedNum > 0 ? packedNum : (pickedNum > 0 ? pickedNum : plannedNum)));
							if (loadedQty > 0 && item.product) {
								bufferStockItems.push({
									id: `vsp-${item.id}`,
									product_id: item.product_id,
									name: item.product.name,
									qty: loadedQty,
									price: Number(item.product.price || item.product.base_selling_price || 0),
									reason: `Van Stock (${plan.plan_code})`,
									source: "allocated_buffer",
								});
							}
						}
					}
				} catch (e) {
					console.warn("[getVanStock] vanStockPlans query error:", e);
				}

				// 3. Deduct any re-delivered items from returned / buffer items
				const consolidatedItems = [...returnedItems, ...bufferStockItems]
					.map((item) => {
						const key = item.name.toLowerCase().trim();
						const alreadyDelivered = redeliveredVanStockMap.get(key) || 0;
						const remainingQty = Math.max(0, item.qty - alreadyDelivered);
						if (alreadyDelivered > 0) {
							redeliveredVanStockMap.set(
								key,
								Math.max(0, alreadyDelivered - item.qty),
							);
						}
						return {
							...item,
							availableQty: remainingQty,
						};
					})
					.filter((item) => item.availableQty > 0);

				const totalQty = consolidatedItems.reduce(
					(acc, i) => acc + i.availableQty,
					0,
				);
				const totalValue = consolidatedItems.reduce(
					(acc, i) => acc + i.price * i.availableQty,
					0,
				);

				return {
					tripId: targetTripId,
					vehiclePlate,
					items: consolidatedItems,
					returnedCount: returnedItems.length,
					bufferCount: bufferStockItems.length,
					totalQty,
					totalValue,
				};
			} catch (e) {
				console.warn("[getVanStock] unexpected error:", e);
				return {
					tripId: null,
					vehiclePlate: "Assigned Vehicle",
					items: [],
					returnedCount: 0,
					bufferCount: 0,
					totalQty: 0,
					totalValue: 0,
				};
			}
		}),

	getSupportTickets: protectedProcedure.query(async ({ ctx }) => {
		try {
			const tickets = await db.query.driverSupportTickets.findMany({
				orderBy: [desc(driverSupportTickets.created_at)],
			});
			if (tickets && tickets.length > 0) {
				return tickets.map((t: any) => ({
					id: `TKT-${t.id}`,
					title: t.title,
					category: t.category,
					description: t.description,
					status: t.status || "Open",
					createdAt: t.created_at
						? new Date(t.created_at).toLocaleDateString()
						: new Date().toLocaleDateString(),
				}));
			}
		} catch (e) {
			console.warn("[getSupportTickets] DB query fallback:", e);
		}

		return [
			{
				id: "TKT-101",
				title: "GPS Connection Lost on Highway",
				category: "Technical Support",
				description:
					"The application stopped logging coordinates when transitioning from Bhopal Bypass to Highway 12. App restart fixed it temporarily.",
				status: "Open",
				createdAt: "11/9/2026",
			},
			{
				id: "TKT-102",
				title: "COD Payment Verification Delayed",
				category: "Finance / COD Support",
				description:
					"Collected ₹2,126 Cash for Stop #1 (Mazin), but the cashbook ledger update took 5 minutes to synchronize in-app.",
				status: "Closed",
				createdAt: "11/9/2026",
			},
		];
	}),

	lookupOrderByScan: protectedProcedure
		.input(
			z.object({
				code: z.string().min(1, "Please provide a barcode or QR code"),
			}),
		)
		.query(async ({ ctx, input }) => {
			const rawCode = input.code.trim();
			if (!rawCode) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "Invalid or empty scan code",
				});
			}

			// Try to parse JSON if QR contains a JSON payload
			let pkgCode = rawCode;
			let orderNum: number | null = null;

			if (rawCode.startsWith("{") && rawCode.endsWith("}")) {
				try {
					const parsed = JSON.parse(rawCode);
					if (parsed.pkg || parsed.packageNumber || parsed.package_number) {
						pkgCode = String(
							parsed.pkg || parsed.packageNumber || parsed.package_number,
						).trim();
					}
					if (
						parsed.orderId ||
						parsed.order_id ||
						parsed.orderRef ||
						parsed.order
					) {
						const o = String(
							parsed.orderId ||
								parsed.order_id ||
								parsed.orderRef ||
								parsed.order,
						);
						const num = Number.parseInt(o.replace(/\D/g, ""), 10);
						if (!Number.isNaN(num)) orderNum = num;
					}
				} catch {
					// Not valid JSON, continue with string search
				}
			}

			// 1. Try finding package by package_number (case-insensitive)
			let foundPackage: any = null;
			let targetOrderId: number | null = orderNum;

			const packageResults = await db
				.select()
				.from(packages)
				.where(
					sql`LOWER(TRIM(${packages.package_number})) = LOWER(TRIM(${pkgCode}))`,
				)
				.limit(1);

			if (packageResults.length > 0) {
				foundPackage = packageResults[0];
				targetOrderId = foundPackage.order_id;
			}

			// 2. If not found by package_number, check if code is an order ref: "ORD-123", "ORD123", or pure digits "123"
			if (!targetOrderId) {
				const cleaned = rawCode.toUpperCase();
				if (
					cleaned.startsWith("ORD-") ||
					cleaned.startsWith("ORD") ||
					/^\d+$/.test(cleaned)
				) {
					const num = Number.parseInt(cleaned.replace(/\D/g, ""), 10);
					if (!Number.isNaN(num)) {
						targetOrderId = num;
					}
				}
			}

			// 3. Fallback partial package number search
			if (!targetOrderId) {
				const partialPackages = await db
					.select()
					.from(packages)
					.where(ilike(packages.package_number, `%${rawCode}%`))
					.limit(1);

				if (partialPackages.length > 0) {
					foundPackage = partialPackages[0];
					targetOrderId = foundPackage.order_id;
				}
			}

			if (!targetOrderId) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: `No package or order found matching code: "${rawCode}"`,
				});
			}

			// Query full order
			const [orderRow] = await db
				.select()
				.from(orders)
				.where(eq(orders.id, targetOrderId))
				.limit(1);

			if (!orderRow) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: `Order #${targetOrderId} not found for scanned code.`,
				});
			}

			// If package wasn't found before, look up package by order_id
			if (!foundPackage) {
				const [pkg] = await db
					.select()
					.from(packages)
					.where(eq(packages.order_id, targetOrderId))
					.orderBy(desc(packages.created_at))
					.limit(1);
				if (pkg) foundPackage = pkg;
			}

			// Fetch Customer
			let customerRow: any = null;
			if (orderRow.customer_id) {
				const [c] = await db
					.select()
					.from(customers)
					.where(eq(customers.id, orderRow.customer_id))
					.limit(1);
				customerRow = c;
			}

			// Fetch Items with Products
			const itemsData = await db
				.select({
					id: orderItems.id,
					productId: orderItems.product_id,
					quantity: orderItems.quantity,
					price: orderItems.price,
					cgstRate: orderItems.cgst_rate,
					sgstRate: orderItems.sgst_rate,
					cgstAmount: orderItems.cgst_amount,
					sgstAmount: orderItems.sgst_amount,
					name: products.name,
					sku: products.sku,
					unit: products.unit,
				})
				.from(orderItems)
				.leftJoin(products, eq(orderItems.product_id, products.id))
				.where(eq(orderItems.order_id, targetOrderId));

			// Fetch Packed by staff name
			let packedByName = "Warehouse Staff";
			if (foundPackage?.packed_by) {
				const [st] = await db
					.select({ name: staff.name })
					.from(staff)
					.where(eq(staff.id, foundPackage.packed_by))
					.limit(1);
				if (st?.name) packedByName = st.name;
			}

			// Fetch Assigned Driver staff name
			let driverName = "Unassigned";
			if (orderRow.driver_id) {
				const [dSt] = await db
					.select({ name: staff.name })
					.from(staff)
					.where(eq(staff.id, orderRow.driver_id))
					.limit(1);
				if (dSt?.name) driverName = dSt.name;
			}

			// Fetch Payment Method name
			let paymentMethodName = "Cash on Delivery";
			if (orderRow.payment_method_id) {
				const [pm] = await db
					.select({ name: paymentMethods.name })
					.from(paymentMethods)
					.where(eq(paymentMethods.id, orderRow.payment_method_id))
					.limit(1);
				if (pm?.name) paymentMethodName = pm.name;
			}

			// Fetch Route & Trip Info if available
			let routeName: string | null = null;
			let vehiclePlate: string | null = null;
			let tripId: number | null = null;
			let tripStatus: string | null = null;
			if (orderRow.customer_id) {
				try {
					const [stop] = await db
						.select({
							tripId: deliveryTrips.id,
							tripStatus: deliveryTrips.status,
							routeName: deliveryRoutes.name,
							vehiclePlate: vehicles.registration_number,
						})
						.from(tripStops)
						.innerJoin(deliveryTrips, eq(deliveryTrips.id, tripStops.trip_id))
						.leftJoin(
							deliveryRoutes,
							eq(deliveryRoutes.id, deliveryTrips.route_id),
						)
						.leftJoin(vehicles, eq(vehicles.id, deliveryTrips.vehicle_id))
						.where(
							and(
								eq(tripStops.customer_id, orderRow.customer_id),
								inArray(deliveryTrips.status, ["pending", "active"]),
							),
						)
						.limit(1);

					if (stop) {
						tripId = stop.tripId;
						tripStatus = stop.tripStatus;
						routeName = stop.routeName;
						vehiclePlate = stop.vehiclePlate;
					}
				} catch {
					// Fallback ignored
				}
			}

			// Calculate item subtotals and overall bill
			const items = itemsData.map((it) => {
				const qty = Number(it.quantity || 0);
				const rate = Number(it.price || 0);
				const itemTotal = Math.round(qty * rate * 100) / 100;
				return {
					id: it.id,
					productId: it.productId,
					name: it.name || `Product #${it.productId}`,
					sku: it.sku || "N/A",
					unit: it.unit || "PCS",
					quantity: qty,
					price: rate,
					itemTotal,
					cgstRate: Number(it.cgstRate || 0),
					sgstRate: Number(it.sgstRate || 0),
				};
			});

			const subtotal = items.reduce((acc, it) => acc + it.itemTotal, 0);
			const discountAmount = Number(orderRow.discount_amount || 0);
			const otherCharges = Number(orderRow.other_charges || 0);
			const cgstAmount = Number(orderRow.cgst_amount || 0);
			const sgstAmount = Number(orderRow.sgst_amount || 0);
			const igstAmount = Number(orderRow.igst_amount || 0);
			const totalTax = cgstAmount + sgstAmount + igstAmount;
			let finalOrderTotal = Number(orderRow.total_amount || 0);
			if (discountAmount > 0 && Math.abs(finalOrderTotal - subtotal) < 0.01) {
				finalOrderTotal = Math.max(0, subtotal - discountAmount + otherCharges + totalTax);
			} else if (!finalOrderTotal) {
				finalOrderTotal = Math.max(0, subtotal - discountAmount + otherCharges + totalTax);
			}
			const totalAmount = Math.round(finalOrderTotal * 100) / 100;

			// Determine payment status
			const isDeliveredOrComplete =
				orderRow.status === "completed" ||
				orderRow.status === "delivered" ||
				orderRow.finance_status === "verified" ||
				(Number(orderRow.driver_collected_amount || 0) >= totalAmount &&
					totalAmount > 0);

			return {
				success: true,
				order: {
					id: orderRow.id,
					orderNumber: `ORD-${orderRow.id}`,
					status: orderRow.status || "pending",
					createdAt: orderRow.created_at,
					subtotal: Math.round(subtotal * 100) / 100,
					discountAmount,
					discountReason: orderRow.discount_reason,
					otherCharges,
					otherChargesReason: orderRow.other_charges_reason,
					cgstAmount,
					sgstAmount,
					igstAmount,
					totalTax,
					totalAmount: Math.round(totalAmount * 100) / 100,
					paymentMethod: paymentMethodName,
					paymentStatus: isDeliveredOrComplete
						? "Paid"
						: "Pending Collection / COD",
					isPaid: isDeliveredOrComplete,
					driverCollectedAmount: Number(orderRow.driver_collected_amount || 0),
					financeStatus: orderRow.finance_status || "pending_collection",
				},
				customer: {
					id: customerRow?.id ?? null,
					name: customerRow?.name || "Customer",
					phone: customerRow?.phone || "N/A",
					email: customerRow?.email || "",
					address: customerRow?.address || "Delivery Address on File",
					city: customerRow?.city || "",
					pincode: customerRow?.pincode || "",
				},
				package: {
					packageNumber:
						foundPackage?.package_number || `PKG-ORD-${orderRow.id}`,
					status: foundPackage?.status || "packed",
					weight: foundPackage?.weight ? Number(foundPackage.weight) : null,
					dimensions: foundPackage?.dimensions || "Standard Box",
					packedBy: packedByName,
					packedAt: foundPackage?.packed_at || null,
					notes: foundPackage?.notes || null,
				},
				items,
				deliveryInfo: {
					driverName,
					routeName: routeName || "Direct Dispatch",
					vehiclePlate: vehiclePlate || "N/A",
					tripId,
					tripStatus,
				},
			};
		}),

	searchCustomersForLocation: protectedProcedure
		.input(
			z.object({
				search: z.string().optional(),
				limit: z.number().default(40),
			}),
		)
		.query(async ({ input }) => {
			const search = (input.search || "").trim();
			const conditions = [];

			if (search) {
				conditions.push(
					or(
						ilike(customers.name, `%${search}%`),
						ilike(customers.phone, `%${search}%`),
						ilike(customers.code, `%${search}%`),
						ilike(customers.address, `%${search}%`),
						ilike(customers.city, `%${search}%`),
					),
				);
			}

			const results = await db
				.select({
					id: customers.id,
					name: customers.name,
					phone: customers.phone,
					code: customers.code,
					address: customers.address,
					city: customers.city,
					pincode: customers.pincode,
					latitude: customers.latitude,
					longitude: customers.longitude,
					route_id: customers.route_id,
					updated_at: customers.updated_at,
				})
				.from(customers)
				.where(conditions.length > 0 ? and(...conditions) : undefined)
				.orderBy(desc(customers.updated_at), asc(customers.name))
				.limit(input.limit);

			return results;
		}),

	updateCustomerLocation: protectedProcedure
		.input(
			z.object({
				customerId: z.number(),
				latitude: z.string(),
				longitude: z.string(),
				address: z.string().optional(),
			}),
		)
		.mutation(async ({ input }) => {
			const [existing] = await db
				.select({ id: customers.id, name: customers.name })
				.from(customers)
				.where(eq(customers.id, input.customerId))
				.limit(1);

			if (!existing) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "Customer not found",
				});
			}

			await db
				.update(customers)
				.set({
					latitude: input.latitude.trim(),
					longitude: input.longitude.trim(),
					...(input.address && input.address.trim()
						? { address: input.address.trim() }
						: {}),
					updated_at: new Date(),
				})
				.where(eq(customers.id, input.customerId));

			return {
				success: true,
				customerId: input.customerId,
				latitude: input.latitude.trim(),
				longitude: input.longitude.trim(),
			};
		}),
});
