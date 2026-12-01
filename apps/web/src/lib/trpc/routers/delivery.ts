import {
	customers,
	deliveryRoutes,
	deliveryStops,
	deliveryTrips,
	gpsLogs,
	orderItems,
	orders,
	packages,
	products,
	proofOfDeliveries,
	roles,
	routeStops,
	salesReturnItems,
	salesReturns,
	staff,
	tripCollections,
	tripStops,
	user,
	userRoles,
	vehicles,
} from "@evaluna/db/schema";
import { TRPCError } from "@trpc/server";
import {
	and,
	asc,
	desc,
	eq,
	inArray,
	not,
	notInArray,
	or,
	sql,
} from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { dispatchNotification } from "@/lib/notification-service";
import { protectedProcedure, roleProcedure, router } from "../init";

async function getDriverIdentifiers(ctx: any): Promise<string[]> {
	const userObj = ctx.user;
	if (!userObj) return [];

	const ids = new Set<string>();

	const addSafe = (val: any) => {
		if (val !== undefined && val !== null && String(val).trim()) {
			const str = String(val).trim();
			ids.add(str);
			ids.add(str.toLowerCase());
		}
	};

	addSafe(userObj.id);
	addSafe(userObj.userId);
	addSafe(userObj.email);
	addSafe(userObj.name);
	addSafe(userObj.staffId);

	if (userObj.staff) {
		addSafe(userObj.staff.id);
		addSafe(userObj.staff.staff_code);
		addSafe(userObj.staff.staffCode);
		addSafe(userObj.staff.name);
		addSafe(userObj.staff.email);
	}

	try {
		// 1. Direct query on user table first for email/name aliases
		const userConditions = [];
		if (userObj.id) {
			userConditions.push(eq(user.id, userObj.id));
		}
		if (userObj.userId && userObj.userId !== userObj.id) {
			userConditions.push(eq(user.id, userObj.userId));
		}
		if (userObj.email) {
			userConditions.push(
				sql`LOWER(TRIM(${user.email})) = LOWER(TRIM(${userObj.email}))`,
			);
		}
		if (userObj.name) {
			userConditions.push(
				sql`LOWER(TRIM(${user.name})) = LOWER(TRIM(${userObj.name}))`,
			);
		}

		const emailsToSearch = new Set<string>();
		const namesToSearch = new Set<string>();

		if (userObj.email) emailsToSearch.add(userObj.email);
		if (userObj.name) namesToSearch.add(userObj.name);

		if (userConditions.length > 0) {
			const usersList = await db.query.user?.findMany({
				where: or(...userConditions),
			});
			if (usersList && usersList.length > 0) {
				for (const u of usersList) {
					addSafe(u.id);
					addSafe(u.email);
					addSafe(u.name);
					if (u.email) emailsToSearch.add(u.email);
					if (u.name) namesToSearch.add(u.name);
				}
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
		if (userObj.staffId && !isNaN(Number(userObj.staffId))) {
			staffConditions.push(eq(staff.id, Number(userObj.staffId)));
		}
		if (userObj.staff?.id && !isNaN(Number(userObj.staff.id))) {
			staffConditions.push(eq(staff.id, Number(userObj.staff.id)));
		}
		if (userObj.id && !isNaN(Number(userObj.id))) {
			staffConditions.push(eq(staff.id, Number(userObj.id)));
		}

		if (staffConditions.length > 0) {
			const staffList = await db.query.staff?.findMany({
				where: or(...staffConditions),
			});
			if (staffList && staffList.length > 0) {
				for (const s of staffList) {
					addSafe(s.id);
					addSafe(s.staff_code);
					addSafe(s.email);
					addSafe(s.name);
				}
			}
		}
	} catch (e) {
		console.warn("[delivery.getDriverIdentifiers] lookup fallback:", e);
	}

	return Array.from(ids).filter(Boolean);
}

function cleanStopText(text?: string | null): string {
	if (!text) return "";
	return text
		.replace(/,\s*madhya\s+pradesh\b/gi, "")
		.replace(/\s*madhya\s+pradesh\b/gi, "")
		.replace(/,\s*m\.?p\.?\b/gi, "")
		.replace(/\s*m\.?p\.?\b/gi, "")
		.trim();
}

function cleanRouteDescription(desc?: string | null): string {
	if (!desc) return "";
	const cleaned = cleanStopText(desc);
	return cleaned
		.split(/\s*(?:->|→)\s*/)
		.map((part) => cleanStopText(part))
		.filter(Boolean)
		.join(" -> ");
}

async function resolveCustomerForStop(
	tx: any,
	stop: {
		customerId?: number;
		name?: string;
		address?: string;
		phone?: string;
	},
	branch: number,
	userUid: string,
	routeId?: number,
): Promise<number | null> {
	if (stop.customerId) return stop.customerId;
	if (!stop.name && !stop.address && !stop.phone) return null;

	const nameClean = cleanStopText(stop.name);
	const addressClean = cleanStopText(stop.address);
	const phoneClean = stop.phone?.trim() || "";

	// 1. Match by phone if available (phone belongs to a unique real person)
	if (phoneClean) {
		const byPhone = await tx.query.customers.findFirst({
			where: and(
				eq(customers.phone, phoneClean),
				eq(customers.branch_id, branch),
			),
		});
		if (byPhone) return byPhone.id;
	}

	// 2. If routeId is provided, first check if a stop customer already exists for THIS specific route
	if (routeId) {
		const conditions = [];
		if (nameClean) {
			conditions.push(sql`LOWER(TRIM(${customers.name})) = LOWER(TRIM(${nameClean}))`);
		}
		if (addressClean) {
			conditions.push(sql`LOWER(TRIM(${customers.address})) = LOWER(TRIM(${addressClean}))`);
		}
		if (conditions.length > 0) {
			const existingRouteStop = await tx
				.select({ customerId: routeStops.customer_id })
				.from(routeStops)
				.innerJoin(customers, eq(customers.id, routeStops.customer_id))
				.where(
					and(
						eq(routeStops.route_id, routeId),
						eq(customers.branch_id, branch),
						or(...conditions),
					),
				)
				.limit(1);

			if (existingRouteStop.length > 0 && existingRouteStop[0]?.customerId) {
				return existingRouteStop[0].customerId;
			}
		}
	}

	// 3. Match candidate customer by name/address ONLY if NOT assigned to any DIFFERENT route
	// This ensures village stops with identical names across distinct routes never share customer IDs!
	if (nameClean || addressClean) {
		const nameOrAddrCondition = [];
		if (nameClean) {
			nameOrAddrCondition.push(sql`LOWER(TRIM(${customers.name})) = LOWER(TRIM(${nameClean}))`);
		}
		if (addressClean) {
			nameOrAddrCondition.push(sql`LOWER(TRIM(${customers.address})) = LOWER(TRIM(${addressClean}))`);
		}
		const candidates = await tx.query.customers.findMany({
			where: and(
				or(...nameOrAddrCondition),
				eq(customers.branch_id, branch),
			),
			limit: 10,
		});

		for (const cand of candidates) {
			const otherStops = await tx
				.select({ routeId: routeStops.route_id })
				.from(routeStops)
				.where(eq(routeStops.customer_id, cand.id))
				.limit(1);

			// Only reuse this customer if it has no assigned route yet, or belongs to this exact route
			if (otherStops.length === 0 || (routeId && otherStops[0].routeId === routeId)) {
				return cand.id;
			}
		}
	}

	// 4. Create new customer with collision-proof unique customer_code
	const uniqueCode = `CUST-${Date.now().toString(36).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
	const email = phoneClean
		? `cust_${phoneClean.replace(/\D/g, "") || Date.now()}_${Math.floor(1000 + Math.random() * 9000)}@evaluna.local`
		: `cust_${Date.now()}_${Math.floor(Math.random() * 100000)}@evaluna.local`;

	const [newCust] = await tx
		.insert(customers)
		.values({
			name:
				nameClean ||
				(addressClean
					? `Stop: ${addressClean.slice(0, 30)}`
					: `Customer ${phoneClean || Date.now()}`),
			email,
			phone: phoneClean || null,
			address: addressClean || null,
			branch_id: branch,
			user_uid: userUid,
			customer_code: uniqueCode,
		})
		.returning();

	return newCust.id;
}

export const deliveryRouter = router({
	// ── Routes ─────────────────────────────────────────────────────────────
	listRoutes: roleProcedure(["admin", "manager", "sales_person"])
		.input(z.object({ branchId: z.number().optional() }))
		.query(async ({ input, ctx }) => {
			const branch = input.branchId || ctx.user?.branchId || 1;
			if (!branch) throw new TRPCError({ code: "BAD_REQUEST" });

			// Clean up auto-generated dummy routes and duplicate route entries
			try {
				const dummyRoutes = await db.query.deliveryRoutes.findMany({
					where: and(
						eq(deliveryRoutes.branch_id, branch),
						or(
							sql`${deliveryRoutes.name} LIKE 'Trip %'`,
							sql`${deliveryRoutes.name} LIKE 'Quick Trip %'`,
						),
					),
				});
				if (dummyRoutes.length > 0) {
					const dummyIds = dummyRoutes.map((r) => r.id);
					await db
						.update(deliveryTrips)
						.set({ route_id: null })
						.where(inArray(deliveryTrips.route_id, dummyIds));
					await db
						.delete(routeStops)
						.where(inArray(routeStops.route_id, dummyIds));
					await db
						.delete(deliveryRoutes)
						.where(inArray(deliveryRoutes.id, dummyIds));
				}

				// Deduplicate routes sharing the same name by keeping the one with lowest ID or highest stop count
				const allCurrentRoutes = await db.query.deliveryRoutes.findMany({
					where: eq(deliveryRoutes.branch_id, branch),
					with: { stops: true },
					orderBy: (r, { asc }) => [asc(r.id)],
				});
				const seenNames = new Map<string, any>();
				const duplicateIdsToDelete: number[] = [];

				for (const r of allCurrentRoutes) {
					const normName = (r.name || "").trim().toLowerCase();
					if (!seenNames.has(normName)) {
						seenNames.set(normName, r);
					} else {
						const existing = seenNames.get(normName);
						// Keep the one with more stops or lower ID
						if ((r.stops?.length || 0) > (existing.stops?.length || 0)) {
							duplicateIdsToDelete.push(existing.id);
							seenNames.set(normName, r);
						} else {
							duplicateIdsToDelete.push(r.id);
						}
					}
				}

				if (duplicateIdsToDelete.length > 0) {
					await db
						.update(deliveryTrips)
						.set({ route_id: null })
						.where(inArray(deliveryTrips.route_id, duplicateIdsToDelete));
					await db
						.delete(routeStops)
						.where(inArray(routeStops.route_id, duplicateIdsToDelete));
					await db
						.delete(deliveryRoutes)
						.where(inArray(deliveryRoutes.id, duplicateIdsToDelete));
				}
			} catch (cleanupErr) {
				console.warn(
					"[listRoutes] Cleanup dummy/duplicate routes:",
					cleanupErr,
				);
			}

			const rawRoutes = await db.query.deliveryRoutes.findMany({
				where: eq(deliveryRoutes.branch_id, branch),
				with: { stops: { with: { customer: true } } },
				orderBy: (r, { asc }) => [asc(r.name)],
			});

			return rawRoutes.map((r) => ({
				...r,
				name: cleanStopText(r.name),
				description: cleanRouteDescription(r.description),
			}));
		}),

	createRoute: roleProcedure(["admin", "manager"])
		.input(
			z.object({
				name: z.string(),
				description: z.string().optional(),
				branchId: z.number().optional(),
				stops: z.array(
					z.object({
						customerId: z.number().optional(),
						sequence: z.number().optional(),
						name: z.string().optional(),
						phone: z.string().optional(),
						address: z.string().optional(),
					}),
				),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			const branch = input.branchId || ctx.user?.branchId || 1;
			if (!branch) throw new TRPCError({ code: "BAD_REQUEST" });

			return await db.transaction(async (tx) => {
				const cleanedName = cleanStopText(input.name);
				const cleanedDesc = cleanRouteDescription(input.description);

				const [route] = await tx
					.insert(deliveryRoutes)
					.values({
						name: cleanedName,
						description: cleanedDesc,
						branch_id: branch,
					})
					.returning();

				// Process stops, creating new customer entries for bulk/custom address entries where needed
				const resolvedStops: { customerId: number; sequence: number }[] = [];
				const seenCustomers = new Set<number>();
				let currentSequence = 1;

				for (const stop of input.stops) {
					const resolvedCustId = await resolveCustomerForStop(
						tx,
						stop,
						branch,
						ctx.user?.id || "manager",
						route.id,
					);

					if (resolvedCustId && !seenCustomers.has(resolvedCustId)) {
						seenCustomers.add(resolvedCustId);
						resolvedStops.push({
							customerId: resolvedCustId,
							sequence: stop.sequence || currentSequence++,
						});
					}
				}

				if (resolvedStops.length > 0) {
					await tx.insert(routeStops).values(
						resolvedStops.map((stop) => ({
							route_id: route.id,
							customer_id: stop.customerId,
							sequence: stop.sequence,
						})),
					);
				}
				return route;
			});
		}),

	// ── Trips ──────────────────────────────────────────────────────────────
	assignTrip: roleProcedure(["admin", "manager"])
		.input(
			z.object({
				routeId: z.number(),
				driverId: z.string(),
				vehicleId: z.number(),
				loaderId: z.string().optional(),
				customerIds: z.array(z.number()).optional(),
				orderIds: z.array(z.number()).optional(),
				stops: z
					.array(
						z.object({
							customerId: z.number().optional(),
							sequence: z.number().optional(),
							name: z.string().optional(),
							phone: z.string().optional(),
							address: z.string().optional(),
						}),
					)
					.optional(),
				branchId: z.number().optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			const database = (ctx as any).db || db;
			const branch = input.branchId || ctx.user?.branchId || 1;
			try {
				return await database.transaction(async (tx) => {
					// Check if any specified orders are already assigned to an active trip
					if (input.orderIds && input.orderIds.length > 0) {
						const activeAssignedStops = await tx
							.select({ orderId: tripStops.id, tripId: tripStops.trip_id })
							.from(tripStops)
							.innerJoin(deliveryTrips, eq(deliveryTrips.id, tripStops.trip_id))
							.where(
								and(
									notInArray(deliveryTrips.status, ["completed", "cancelled"]),
								),
							);
						// Also check direct orders table if assigned to trip / driver
						const alreadyAssignedOrders = await tx.query.orders.findMany({
							where: and(
								inArray(orders.id, input.orderIds),
								inArray(orders.status, [
									"ready_for_dispatch",
									"out_for_delivery",
								]),
							),
						});
						if (
							alreadyAssignedOrders.length === input.orderIds.length &&
							input.orderIds.length > 0
						) {
							throw new TRPCError({
								code: "BAD_REQUEST",
								message:
									"All selected orders are already assigned to an active delivery trip.",
							});
						}
					}

					// 1. Create Trip
					const [trip] = await tx
						.insert(deliveryTrips)
						.values({
							route_id: input.routeId,
							driver_id: input.driverId,
							vehicle_id: input.vehicleId,
							loader_id: input.loaderId || null,
							status: "ready_for_loading",
						})
						.returning();

					// 2. Resolve stops: either from input.stops or from routeStops filtered by input.customerIds
					const resolvedStops: { customerId: number; sequence: number }[] = [];
					const seenCustomers = new Set<number>();
					let currentSequence = 1;

					if (input.stops && input.stops.length > 0) {
						for (const stop of input.stops) {
							const resolvedCustId = await resolveCustomerForStop(
								tx,
								stop,
								branch,
								ctx.user?.id || "manager",
								input.routeId,
							);

							if (resolvedCustId && !seenCustomers.has(resolvedCustId)) {
								seenCustomers.add(resolvedCustId);
								resolvedStops.push({
									customerId: resolvedCustId,
									sequence: stop.sequence || currentSequence++,
								});
							}
						}
					} else {
						const stops = await tx
							.select()
							.from(routeStops)
							.where(eq(routeStops.route_id, input.routeId))
							.orderBy(asc(routeStops.sequence));

						let targetStops = stops;
						if (input.customerIds && input.customerIds.length > 0) {
							const selectedSet = new Set(input.customerIds);
							targetStops = stops.filter((s) => selectedSet.has(s.customer_id));
						}

						for (const s of targetStops) {
							if (!seenCustomers.has(s.customer_id)) {
								seenCustomers.add(s.customer_id);
								resolvedStops.push({
									customerId: s.customer_id,
									sequence: currentSequence++,
								});
							}
						}
					}

					if (resolvedStops.length > 0) {
						await tx.insert(tripStops).values(
							resolvedStops.map((s) => ({
								trip_id: trip.id,
								customer_id: s.customerId,
								sequence: s.sequence,
								status: "pending",
							})),
						);
					}

					// 3. Update assigned orders with driver_id
					try {
						let driverStaffId: number | null = null;
						if (tx.query && (tx.query as any).staff) {
							const staffRow = await (tx.query as any).staff.findFirst({
								where: (s: any, { eq, or }: any) =>
									or(
										eq(s.email, input.driverId),
										sql`LOWER(TRIM(${s.email})) = LOWER(TRIM(${input.driverId}))`,
										eq(s.staff_code, input.driverId),
										sql`LOWER(TRIM(${s.name})) = LOWER(TRIM(${input.driverId}))`,
									),
							});
							if (staffRow) {
								driverStaffId = staffRow.id;
							}
						}
						if (driverStaffId === null && tx.query && (tx.query as any).user) {
							const userRow = await (tx.query as any).user.findFirst({
								where: (u: any, { eq, or }: any) =>
									or(
										eq(u.id, input.driverId),
										sql`LOWER(TRIM(${u.email})) = LOWER(TRIM(${input.driverId}))`,
									),
							});
							if (userRow && (tx.query as any).staff) {
								const staffMatch = await (tx.query as any).staff.findFirst({
									where: (s: any, { eq, or }: any) =>
										or(
											eq(s.email, userRow.email),
											sql`LOWER(TRIM(${s.email})) = LOWER(TRIM(${userRow.email}))`,
											sql`LOWER(TRIM(${s.name})) = LOWER(TRIM(${userRow.name}))`,
										),
								});
								if (staffMatch) {
									driverStaffId = staffMatch.id;
								}
							}
						}
						if (
							driverStaffId === null &&
							!isNaN(Number(input.driverId)) &&
							Number(input.driverId) > 0
						) {
							driverStaffId = Number(input.driverId);
						}

						if (input.orderIds && input.orderIds.length > 0) {
							await tx
								.update(orders)
								.set({
									...(driverStaffId !== null
										? { driver_id: driverStaffId }
										: {}),
									status: "ready_for_loading",
								})
								.where(inArray(orders.id, input.orderIds));
						} else if (resolvedStops.length > 0) {
							const custIds = resolvedStops.map((s) => s.customerId);
							await tx
								.update(orders)
								.set({
									...(driverStaffId !== null
										? { driver_id: driverStaffId }
										: {}),
									status: "ready_for_loading",
								})
								.where(
									and(
										inArray(orders.customer_id, custIds),
										inArray(orders.status, [
											"confirmed",
											"processing",
											"packed",
											"ready_for_dispatch",
											"ready_for_loading",
										]),
									),
								);
						}
					} catch (e) {
						// Non-critical background sync
					}

					return trip;
				});
			} catch (err: any) {
				const fs = require("fs");
				const path = require("path");
				const errorLog = `
=========================================
TIMESTAMP: ${new Date().toISOString()}
ERROR MESSAGE: ${err.message}
ERROR CODE: ${err.code}
ERROR DETAIL: ${err.detail}
ERROR CONSTRAINT: ${err.constraint}
ERROR TABLE: ${err.table}
=========================================
`;
				fs.appendFileSync(
					path.join(process.cwd(), "scratch/error-details.txt"),
					errorLog,
				);
				throw err;
			}
		}),

	myTrips: protectedProcedure.query(async ({ ctx }) => {
		const database = ctx.db || db;
		const driverIds = await getDriverIdentifiers(ctx);
		return await database.query.deliveryTrips.findMany({
			where:
				driverIds.length > 0
					? inArray(deliveryTrips.driver_id, driverIds)
					: eq(deliveryTrips.driver_id, ctx.user.id),
			with: {
				route: true,
				stops: {
					with: { customer: true },
					orderBy: (s, { asc }) => [asc(s.sequence)],
				},
				vehicle: true,
			},
			orderBy: (t, { desc }) => [desc(t.created_at)],
		});
	}),

	// ── Live Execution ─────────────────────────────────────────────────────
	activeTrips: roleProcedure(["admin", "manager"]).query(async () => {
		const activeTripsList = await db.query.deliveryTrips.findMany({
			where: eq(deliveryTrips.status, "active"),
			with: {
				driver: true,
				stops: {
					with: { customer: true },
					orderBy: (s, { asc }) => [asc(s.sequence)],
				},
				vehicle: true,
			},
		});

		const tripIds = activeTripsList.map((t) => t.id);
		if (tripIds.length === 0) return [];

		// Fetch latest GPS log for each active trip
		const logs = await db.query.gpsLogs.findMany({
			where: (t, { inArray }) => inArray(t.trip_id, tripIds),
			orderBy: (t, { desc }) => [desc(t.timestamp)],
		});

		return activeTripsList.map((trip) => {
			const latestLog = logs.find((l) => l.trip_id === trip.id);
			return { ...trip, latestLog };
		});
	}),

	updateTripStatus: protectedProcedure
		.input(
			z.object({
				tripId: z.number(),
				status: z.enum(["pending", "active", "completed", "cancelled"]),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			if (input.status === "active") {
				const [existingTrip] = await db
					.select({ id: deliveryTrips.id, status: deliveryTrips.status })
					.from(deliveryTrips)
					.where(eq(deliveryTrips.id, input.tripId));

				if (
					existingTrip &&
					existingTrip.status !== "loaded" &&
					existingTrip.status !== "active"
				) {
					throw new TRPCError({
						code: "BAD_REQUEST",
						message: `Trip #${input.tripId} cannot be dispatched yet. It must first be physically loaded and verified by the warehouse loader (Current status: "${existingTrip.status}").`,
					});
				}
			}

			await db
				.update(deliveryTrips)
				.set({
					status: input.status,
					...(input.status === "active" ? { start_time: new Date() } : {}),
					...(input.status === "completed" ? { end_time: new Date() } : {}),
				})
				.where(eq(deliveryTrips.id, input.tripId));

			// Fetch trip details to sync associated orders and notify stakeholders
			try {
				const trip = await db.query.deliveryTrips.findFirst({
					where: eq(deliveryTrips.id, input.tripId),
					with: {
						stops: { with: { customer: true } },
						driver: true,
						vehicle: true,
						route: true,
					},
				});

				if (trip) {
					const custIds = (trip.stops || [])
						.map((s) => s.customer_id)
						.filter(Boolean) as number[];

					if (input.status === "active" && custIds.length > 0) {
						// Transition associated orders to out_for_delivery
						// Include ALL pre-delivery statuses to ensure orders are propagated
						await db
							.update(orders)
							.set({ status: "out_for_delivery" })
							.where(
								and(
									inArray(orders.customer_id, custIds),
									notInArray(orders.status, [
										"delivered",
										"cancelled",
										"out_for_delivery",
									]),
								),
							);

						// Also update orders directly assigned to the driver (driver_id) to out_for_delivery
						if (trip.driver_id) {
							try {
								const driverUser = await db.query.user.findFirst({
									where: (u, { eq, or }) =>
										or(
											eq(u.id, trip.driver_id),
											sql`LOWER(TRIM(${u.email})) = LOWER(TRIM(${trip.driver_id}))`,
											sql`LOWER(TRIM(${u.name})) = LOWER(TRIM(${trip.driver_id}))`,
										),
									columns: { id: true, email: true, name: true },
								});
								if (driverUser) {
									const driverStaff = await db.query.staff.findFirst({
										where: (s, { or }) =>
											or(
												sql`LOWER(TRIM(${s.email})) = LOWER(TRIM(${driverUser.email ?? ""}))`,
												sql`LOWER(TRIM(${s.name})) = LOWER(TRIM(${driverUser.name ?? ""}))`,
											),
										columns: { id: true },
									});
									if (driverStaff) {
										await db
											.update(orders)
											.set({ status: "out_for_delivery" })
											.where(
												and(
													eq(orders.driver_id, driverStaff.id),
													notInArray(orders.status, [
														"delivered",
														"cancelled",
														"out_for_delivery",
													]),
												),
											);
									}
								}
							} catch (driverSyncErr) {
								console.warn(
									"[updateTripStatus] Driver order sync error (non-critical):",
									driverSyncErr,
								);
							}
						}

						// Notify Driver and Manager
						await dispatchNotification({
							type: "info",
							priority: "high",
							title: `Trip #${input.tripId} Dispatched`,
							message: `Delivery Trip #${input.tripId} (${trip.route?.name || "Route"}) with ${custIds.length} stop(s) is now Out for Delivery with driver ${trip.driver?.name || "assigned driver"}.`,
							branchId: (ctx.user?.branchId as number) || 1,
							channels: ["in_app"],
							referenceType: "trips",
							referenceId: input.tripId,
							metadata: {
								trip_id: input.tripId,
								driver_id: trip.driver_id,
								driver_name: trip.driver?.name,
								stops_count: custIds.length,
							},
						});
					} else if (input.status === "completed" && custIds.length > 0) {
						// Transition remaining orders to delivered if not already
						await db
							.update(orders)
							.set({ status: "delivered" })
							.where(
								and(
									inArray(orders.customer_id, custIds),
									inArray(orders.status, [
										"out_for_delivery",
										"packed",
										"ready_for_loading",
										"loaded",
									]),
								),
							);

						await dispatchNotification({
							type: "info",
							priority: "normal",
							title: `Trip #${input.tripId} Completed`,
							message: `Driver ${trip.driver?.name || "Driver"} has completed all deliveries for Trip #${input.tripId}.`,
							branchId: (ctx.user?.branchId as number) || 1,
							channels: ["in_app"],
							referenceType: "trips",
							referenceId: input.tripId,
						});
					}
				}
			} catch (syncErr) {
				console.warn(
					"[updateTripStatus] Order status sync or notification warning:",
					syncErr,
				);
			}

			return { success: true };
		}),

	updateStopStatus: protectedProcedure
		.input(
			z.object({
				stopId: z.number(),
				status: z.enum([
					"pending",
					"arrived",
					"delivered",
					"partially_delivered",
					"skipped",
					"failed",
				]),
				reason: z.string().optional(),
			}),
		)
		.mutation(async ({ input }) => {
			await db
				.update(tripStops)
				.set({
					status: input.status,
					comments: input.reason,
					...(input.status === "arrived" ? { arrival_time: new Date() } : {}),
					...([
						"delivered",
						"partially_delivered",
						"skipped",
						"failed",
					].includes(input.status)
						? { departure_time: new Date() }
						: {}),
				})
				.where(eq(tripStops.id, input.stopId));
			return { success: true };
		}),

	logGps: protectedProcedure
		.input(
			z.object({
				tripId: z.number(),
				lat: z.number(),
				lng: z.number(),
				speed: z.number().optional(),
				batteryLevel: z.number().optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			await db.insert(gpsLogs).values({
				trip_id: input.tripId,
				latitude: input.lat.toString(),
				longitude: input.lng.toString(),
				speed: input.speed?.toString(),
				battery_level: input.batteryLevel?.toString(),
				timestamp: new Date(),
			});
			return { success: true };
		}),

	getStopDetails: protectedProcedure
		.input(z.object({ stopId: z.number() }))
		.query(async ({ input }) => {
			const stop = await db.query.tripStops.findFirst({
				where: eq(tripStops.id, input.stopId),
				with: {
					customer: true,
				},
			});

			if (!stop) throw new TRPCError({ code: "NOT_FOUND" });

			// Find orders for this customer that are out for delivery or ready (simplified)
			const customerOrders = await db.query.orders.findMany({
				where: and(eq(orders.customer_id, stop.customer_id)),
			});

			const orderIds = customerOrders.map((o) => o.id);
			let items: any[] = [];

			if (orderIds.length > 0) {
				const orderItemsList = await db.query.orderItems.findMany({
					where: inArray(orderItems.order_id, orderIds),
					with: {
						product: true,
					},
				});
				items = orderItemsList.map((item: any) => ({
					product_id: item.product_id,
					product: { name: item.product?.name || `Product #${item.product_id}` },
					quantity: Number(item.quantity) || 1,
				}));
			}

			return {
				...stop,
				items,
			};
		}),

	processPartialReturn: protectedProcedure
		.input(
			z.object({
				stopId: z.number(),
				returnedItems: z.array(
					z.object({
						productId: z.number(),
						quantity: z.number(),
						reason: z.string(),
					}),
				),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			const stop = await db.query.tripStops.findFirst({
				where: eq(tripStops.id, input.stopId),
			});

			if (!stop) throw new TRPCError({ code: "NOT_FOUND" });

			// Find the active order for this customer
			const activeOrder = await db.query.orders.findFirst({
				where: and(eq(orders.customer_id, stop.customer_id)),
			});
			if (!activeOrder)
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "No active order found for this customer",
				});

			// Fetch product prices to calculate totals
			const productIds = input.returnedItems.map((i) => i.productId);
			const productsData = await db.query.products.findMany({
				where: inArray(products.id, productIds.length ? productIds : [0]),
				columns: { id: true, price: true },
			});

			const productPriceMap = new Map(
				productsData.map((p) => [p.id, Number(p.price || 0)]),
			);

			let totalReturnAmount = 0;
			const returnItemsData = input.returnedItems.map((item) => {
				const price = productPriceMap.get(item.productId) || 0;
				const refundAmount = price * item.quantity;
				totalReturnAmount += refundAmount;
				return {
					product_id: item.productId,
					quantity: item.quantity,
					price: price.toString(),
					refund_amount: refundAmount.toString(),
					condition: "damaged",
					reason: item.reason,
				};
			});

			await db.transaction(async (tx) => {
				// 1. Create Sales Return Record
				const [salesReturn] = await tx
					.insert(salesReturns)
					.values({
						order_id: activeOrder.id,
						customer_id: stop.customer_id,
						status: "pending",
						total_amount: totalReturnAmount.toString(),
						user_uid: ctx.user?.id || "driver",
					})
					.returning();

				// 2. Insert Return Items
				if (returnItemsData.length > 0) {
					await tx.insert(salesReturnItems).values(
						returnItemsData.map((item) => ({
							...item,
							return_id: salesReturn.id,
						})),
					);
				}

				// 3. Mark Stop as partially delivered
				await tx
					.update(tripStops)
					.set({
						status: "partially_delivered",
						comments: "Partial return processed",
						resolved_at: new Date(),
					})
					.where(eq(tripStops.id, input.stopId));
			});

			return { success: true };
		}),

	// New endpoint for vehicle location updates
	updateVehicleLocation: protectedProcedure
		.input(
			z.object({
				tripId: z.number(),
				latitude: z.number(),
				longitude: z.number(),
				speed: z.number().optional(),
				batteryLevel: z.number().optional(),
			}),
		)
		.mutation(async ({ input }) => {
			await db.insert(gpsLogs).values({
				trip_id: input.tripId,
				latitude: input.latitude.toString(),
				longitude: input.longitude.toString(),
				speed: input.speed?.toString(),
				battery_level: input.batteryLevel?.toString(),
				timestamp: new Date(),
			});
			return { success: true };
		}),

	// New endpoint to get trips for driver
	getTrips: protectedProcedure
		.input(z.object({ branch_id: z.number().optional() }))
		.query(async ({ input, ctx }) => {
			const driverIds = await getDriverIdentifiers(ctx);
			return await db.query.deliveryTrips.findMany({
				where:
					driverIds.length > 0
						? inArray(deliveryTrips.driver_id, driverIds)
						: eq(deliveryTrips.driver_id, ctx.user.id),
				with: {
					route: true,
					stops: {
						with: { customer: true },
						orderBy: (s, { asc }) => [asc(s.sequence)],
					},
					vehicle: true,
				},
				orderBy: (t, { desc }) => [desc(t.created_at)],
			});
		}),

	// ── Dispatcher Panel ────────────────────────────────────────────────────
	listDrivers: roleProcedure(["admin", "manager"])
		.input(z.object({ branchId: z.number().optional() }))
		.query(async ({ input, ctx }) => {
			// Query all real authenticated users with their userRoles
			const allUsers = await db.query.user.findMany({
				with: {
					userRoles: {
						with: {
							role: true,
						},
					},
				},
			});

			const staffMembers = await db.query.staff.findMany({
				where: (s, { eq, or }) =>
					or(
						eq(s.role, "delivery"),
						eq(s.role, "driver"),
						eq(s.role, "delivery_boy"),
					),
				columns: {
					id: true,
					staff_code: true,
					name: true,
					email: true,
					role: true,
					phone: true,
				},
			});

			// Only include users who actually have an authenticated user account (and dashboard)
			const driverUsers = allUsers.filter((u) => {
				const hasDriverUserRole = u.userRoles?.some((r: any) =>
					["delivery", "driver", "delivery_boy"].includes(
						r.role?.name?.toLowerCase() || "",
					),
				);
				const hasDriverStaffRecord = staffMembers.some(
					(s) =>
						s.id === u.staff_id ||
						(s.email &&
							u.email &&
							s.email.toLowerCase() === u.email.toLowerCase()),
				);
				return hasDriverUserRole || hasDriverStaffRecord;
			});

			const result = driverUsers.map((u) => {
				const matchingStaff = staffMembers.find(
					(s) =>
						s.id === u.staff_id ||
						(s.email &&
							u.email &&
							s.email.toLowerCase() === u.email.toLowerCase()) ||
						(s.name && u.name && s.name.toLowerCase() === u.name.toLowerCase()),
				);

				return {
					id: u.id,
					name: u.name,
					email: u.email,
					role: "driver",
					image: u.image || null,
					phone: matchingStaff?.phone || null,
					staff_code:
						matchingStaff?.staff_code ||
						(u.staff_id ? `EMP-${u.staff_id}` : null),
				};
			});

			return result;
		}),

	listLoaders: roleProcedure(["admin", "manager"])
		.input(z.object({ branchId: z.number().optional() }))
		.query(async ({ input, ctx }) => {
			const allUsers = await db.query.user.findMany({
				with: {
					userRoles: {
						with: {
							role: true,
						},
					},
				},
			});

			const staffMembers = await db.query.staff.findMany({
				where: (s, { eq }) => eq(s.role, "loader"),
				columns: {
					id: true,
					staff_code: true,
					name: true,
					email: true,
					role: true,
					phone: true,
				},
			});

			// Only include users who actually have an authenticated user account (and dashboard)
			const loaderUsers = allUsers.filter((u) => {
				const hasLoaderUserRole = u.userRoles?.some((r: any) =>
					["loader"].includes(r.role?.name?.toLowerCase() || ""),
				);
				const hasLoaderStaffRecord = staffMembers.some(
					(s) =>
						s.id === u.staff_id ||
						(s.email &&
							u.email &&
							s.email.toLowerCase() === u.email.toLowerCase()),
				);
				return hasLoaderUserRole || hasLoaderStaffRecord;
			});

			let list = loaderUsers.map((u) => {
				const matchingStaff = staffMembers.find(
					(s) =>
						s.id === u.staff_id ||
						(s.email &&
							u.email &&
							s.email.toLowerCase() === u.email.toLowerCase()) ||
						(s.name && u.name && s.name.toLowerCase() === u.name.toLowerCase()),
				);

				return {
					id: u.id,
					name: u.name,
					email: u.email,
					role: "loader",
					image: u.image || null,
					phone: matchingStaff?.phone || null,
					staff_code:
						matchingStaff?.staff_code ||
						(u.staff_id ? `EMP-${u.staff_id}` : null),
				};
			});

			// Fallback: If no dedicated loader role yet, list warehouse/staff users with user accounts
			if (list.length === 0) {
				list = allUsers.slice(0, 10).map((u) => ({
					id: u.id,
					name: u.name,
					email: u.email,
					role: "loader",
					image: u.image || null,
					phone: null,
					staff_code: u.staff_id ? `EMP-${u.staff_id}` : null,
				}));
			}

			return list;
		}),

	releaseToLoader: roleProcedure(["admin", "manager"])
		.input(z.object({ tripId: z.number() }))
		.mutation(async ({ input, ctx }) => {
			const database = (ctx as any).db || db;
			const [trip] = await database
				.select()
				.from(deliveryTrips)
				.where(eq(deliveryTrips.id, input.tripId));

			if (!trip) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: `Trip #${input.tripId} not found`,
				});
			}

			if (!trip.driver_id) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "Driver must be assigned before releasing trip to loader.",
				});
			}

			if (!trip.vehicle_id) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "Vehicle must be assigned before releasing trip to loader.",
				});
			}

			await database
				.update(deliveryTrips)
				.set({
					status: "ready_for_loading",
					released_at: new Date(),
					released_by_id: ctx.user?.id || "manager",
					updated_at: new Date(),
				})
				.where(eq(deliveryTrips.id, input.tripId));

			try {
				await dispatchNotification({
					type: "info",
					priority: "high",
					title: `Loading Task Assigned - Trip #${input.tripId}`,
					message: `Trip #${input.tripId} has been released for loading.`,
					branchId: (ctx.user?.branchId as number) || 1,
					channels: ["in_app"],
					referenceType: "trips",
					referenceId: input.tripId,
				});
			} catch (e) {
				// Non-critical notification fallback
			}

			return {
				success: true,
				tripId: input.tripId,
				status: "ready_for_loading",
			};
		}),

	getRouteWaitingPool: roleProcedure(["admin", "manager"])
		.input(z.object({ branchId: z.number().optional() }))
		.query(async ({ input, ctx }) => {
			const branch = input.branchId || ctx.user?.branchId || 1;

			const routes = await db.query.deliveryRoutes.findMany({
				where: eq(deliveryRoutes.branch_id, branch),
				with: {
					stops: {
						with: {
							customer: true,
						},
						orderBy: (s, { asc }) => [asc(s.sequence)],
					},
				},
				orderBy: (r, { asc }) => [asc(r.name)],
			});

			const rawRealRoutes = routes.filter(
				(r) =>
					!r.name?.startsWith("Trip ") && !r.name?.startsWith("Quick Trip "),
			);
			const seenRouteNames = new Set<string>();
			const realRoutes: typeof rawRealRoutes = [];
			for (const r of rawRealRoutes) {
				const nameKey = (r.name || "").trim().toLowerCase();
				if (!seenRouteNames.has(nameKey)) {
					seenRouteNames.add(nameKey);
					realRoutes.push(r);
				}
			}

			// Find order IDs that are already assigned to active delivery trips
			const activeTripsStops = await db
				.select({ orderId: tripStops.id, customerId: tripStops.customer_id })
				.from(tripStops)
				.innerJoin(deliveryTrips, eq(deliveryTrips.id, tripStops.trip_id))
				.where(notInArray(deliveryTrips.status, ["completed", "cancelled"]));

			const activeTripCustomerIds = new Set(
				activeTripsStops.map((s) => s.customerId).filter(Boolean),
			);

			const rawOrders = await db.query.orders.findMany({
				where: notInArray(orders.status, [
					"cancelled",
					"completed",
					"delivered",
					"dispatched",
					"out_for_delivery",
					"pending_review",
					"under_review",
					"ready_for_dispatch",
				]),
				with: {
					customer: true,
				},
				orderBy: (o, { desc }) => [desc(o.created_at)],
			});

			// Filter out orders whose customer is already in an active trip or whose order is ready_for_dispatch
			const allOrders = rawOrders.filter((o) => !o.driver_id);

			const packedOrderIds = new Set<number>();
			try {
				if (db.query && (db.query as any).packages) {
					const allPackages = await (db.query as any).packages.findMany({
						where: inArray(packages.status, [
							"packed",
							"ready_for_dispatch",
							"completed",
						]),
					});
					if (allPackages) {
						for (const p of allPackages) {
							if (p.order_id) packedOrderIds.add(p.order_id);
						}
					}
				}
			} catch (pkgErr) {
				// Fallback if packages table not yet migrated in current DB
			}

			// Build map of customer -> assigned route from route_stops
			// This ensures strict route isolation: a customer assigned to Route A will NEVER appear under Route B
			const customerAssignedRouteMap = new Map<number, number>();
			for (const r of realRoutes) {
				for (const s of r.stops) {
					if (s.customer_id) {
						customerAssignedRouteMap.set(s.customer_id, r.id);
					}
				}
			}

			// Track all orders claimed by defined routes
			const claimedOrderIds = new Set<number>();

			const definedRouteResults = realRoutes.map((route) => {
				const routeCustIds = new Set(
					route.stops.map((s) => s.customer_id).filter(Boolean),
				);

				// Initialize pre-configured village stops from route description or route stops
				const villageMap = new Map<string, any[]>();
				const preConfiguredVillages: string[] = [];
				const cleanedDesc = cleanRouteDescription(route.description);

				if (cleanedDesc && cleanedDesc.includes("->")) {
					for (const v of cleanedDesc.split("->")) {
						const trimmed = cleanStopText(v);
						if (trimmed && !villageMap.has(trimmed)) {
							villageMap.set(trimmed, []);
							preConfiguredVillages.push(trimmed);
						}
					}
				} else if (cleanedDesc && cleanedDesc.includes(",")) {
					for (const v of cleanedDesc.split(",")) {
						const trimmed = cleanStopText(v);
						if (trimmed && !villageMap.has(trimmed)) {
							villageMap.set(trimmed, []);
							preConfiguredVillages.push(trimmed);
						}
					}
				}

				for (const stop of route.stops) {
					const cust = stop.customer;
					const rawName = cust?.address
						? cust.address.split(",")[0].trim()
						: cust?.name?.replace(/^Stop:\s*/, "").trim() ||
							`Stop ${stop.sequence}`;
					const vName = cleanStopText(rawName);
					if (vName && !villageMap.has(vName)) {
						villageMap.set(vName, []);
						preConfiguredVillages.push(vName);
					}
				}

				const routeOrders = allOrders.filter((order) => {
					// 1. Strict Route Isolation:
					// If the order or customer is assigned to a route, it MUST match THIS route exactly!
					// Prevents orders from hopping to another route just because of matching village names.
					const assignedRouteId =
						(order as any).route_id ||
						(order.customer_id ? customerAssignedRouteMap.get(order.customer_id) : null);

					if (assignedRouteId) {
						return assignedRouteId === route.id;
					}

					// 2. Unassigned customer fallback: match only if the customer address contains a village stop of THIS route
					const cust = order.customer;
					const custAddress = (cust?.address || "").trim().toLowerCase();
					const custName = (cust?.name || "").trim().toLowerCase();

					if (!custAddress && !custName) return false;

					const addressVillage = custAddress ? custAddress.split(",")[0].trim() : "";
					return preConfiguredVillages.some((v) => {
						const vLower = v.toLowerCase();
						return (
							(addressVillage && addressVillage === vLower) ||
							custAddress === vLower ||
							custName === vLower ||
							custAddress.includes(vLower)
						);
					});
				});

				const waitingCount = routeOrders.length;
				const readyCount = routeOrders.filter(
					(o) =>
						o.status === "packed" ||
						o.status === "ready_for_loading" ||
						o.status === "ready_for_dispatch" ||
						packedOrderIds.has(o.id),
				).length;
				const pickingCount = routeOrders.filter(
					(o) =>
						!packedOrderIds.has(o.id) &&
						o.status !== "packed" &&
						(o.status === "confirmed" ||
							o.status === "processing" ||
							o.status === "picking"),
				).length;
				const packingCount = routeOrders.filter(
					(o) =>
						!packedOrderIds.has(o.id) &&
						(o.status === "ready_for_packing" || o.status === "packing"),
				).length;

				for (const order of routeOrders) {
					claimedOrderIds.add(order.id);
					const cust = order.customer;
					const custAddress = (cust?.address || "").trim().toLowerCase();
					const custName = (cust?.name || "").trim().toLowerCase();
					const addressVillage = custAddress ? custAddress.split(",")[0].trim() : "";
					const isOrderReady =
						order.status === "packed" ||
						order.status === "ready_for_loading" ||
						order.status === "ready_for_dispatch" ||
						packedOrderIds.has(order.id);

					// Find best matching pre-configured village stop on THIS route
					let targetVillage = preConfiguredVillages.find((v) => {
						const vLower = v.toLowerCase();
						return (
							(addressVillage && addressVillage === vLower) ||
							custAddress === vLower ||
							custName === vLower
						);
					});

					if (!targetVillage) {
						targetVillage = preConfiguredVillages.find((v) => {
							const vLower = v.toLowerCase();
							if (vLower.length < 3) return false;
							return custAddress.includes(vLower) || custName.includes(vLower);
						});
					}

					if (!targetVillage) {
						targetVillage = cust?.address
							? cust.address.split(",")[0].trim()
							: "Other Stops";
					}

					if (!villageMap.has(targetVillage)) {
						villageMap.set(targetVillage, []);
					}

					villageMap.get(targetVillage)?.push({
						id: order.id,
						customerId: order.customer_id,
						orderNumber: order.order_number || `ORD-${order.id}`,
						customerName: cust?.name || "Customer",
						status: isOrderReady ? "packed" : order.status,
						createdAt: order.created_at,
						isReady: isOrderReady,
					});
				}

				const villages = Array.from(villageMap.entries()).map(
					([villageName, ordersList]) => ({
						name: villageName,
						orderCount: ordersList.length,
						orders: ordersList,
					}),
				);

				const latestOrder = routeOrders[0]?.created_at || null;

				return {
					routeId: route.id,
					routeName: cleanStopText(route.name),
					description: cleanRouteDescription(route.description),
					waitingCount,
					readyCount,
					pickingCount,
					packingCount,
					villageCount: villages.length,
					villages,
					latestOrderTime: latestOrder,
					orders: routeOrders.map((o) => {
						const isOrderReady =
							o.status === "packed" ||
							o.status === "ready_for_loading" ||
							o.status === "ready_for_dispatch" ||
							packedOrderIds.has(o.id);
						return {
							id: o.id,
							orderNumber: o.order_number || `ORD-${o.id}`,
							customerId: o.customer_id,
							customerName: o.customer?.name || "Customer",
							village: o.customer?.address
								? o.customer.address.split(",")[0].trim()
								: "Stop",
							status: isOrderReady ? "packed" : o.status,
							createdAt: o.created_at,
							isReady: isOrderReady,
							isEligibleForTrip: true,
						};
					}),
				};
			});

			// Catch-all: Any remaining active orders whose addresses or village stops didn't match any pre-configured route description
			const unassignedOrders = allOrders.filter((o) => !claimedOrderIds.has(o.id));
			if (unassignedOrders.length > 0) {
				const unassignedVillageMap = new Map<string, any[]>();
				for (const o of unassignedOrders) {
					const cust = o.customer;
					const vName = cust?.address ? cust.address.split(",")[0].trim() : "Direct / Unassigned";
					if (!unassignedVillageMap.has(vName)) {
						unassignedVillageMap.set(vName, []);
					}
					const isOrderReady =
						o.status === "packed" ||
						o.status === "ready_for_loading" ||
						o.status === "ready_for_dispatch" ||
						packedOrderIds.has(o.id);
					unassignedVillageMap.get(vName)?.push({
						id: o.id,
						customerId: o.customer_id,
						orderNumber: o.order_number || `ORD-${o.id}`,
						customerName: cust?.name || "Customer",
						status: isOrderReady ? "packed" : o.status,
						createdAt: o.created_at,
						isReady: isOrderReady,
					});
				}

				const unassignedVillages = Array.from(unassignedVillageMap.entries()).map(
					([villageName, ordersList]) => ({
						name: villageName,
						orderCount: ordersList.length,
						orders: ordersList,
					}),
				);

				const unassignedReadyCount = unassignedOrders.filter(
					(o) =>
						o.status === "packed" ||
						o.status === "ready_for_loading" ||
						o.status === "ready_for_dispatch" ||
						packedOrderIds.has(o.id),
				).length;

				definedRouteResults.push({
					routeId: 999999, // Virtual Route ID for Unassigned Pool
					routeName: "OTHER VILLAGES & UNASSIGNED ORDERS",
					description: "Orders waiting for dispatch whose village/address is not yet mapped to a fixed route",
					waitingCount: unassignedOrders.length,
					readyCount: unassignedReadyCount,
					pickingCount: unassignedOrders.filter((o) => !packedOrderIds.has(o.id) && (o.status === "confirmed" || o.status === "processing" || o.status === "picking")).length,
					packingCount: unassignedOrders.filter((o) => !packedOrderIds.has(o.id) && (o.status === "ready_for_packing" || o.status === "packing")).length,
					villageCount: unassignedVillages.length,
					villages: unassignedVillages,
					latestOrderTime: unassignedOrders[0]?.created_at || null,
					orders: unassignedOrders.map((o) => {
						const isOrderReady =
							o.status === "packed" ||
							o.status === "ready_for_loading" ||
							o.status === "ready_for_dispatch" ||
							packedOrderIds.has(o.id);
						return {
							id: o.id,
							orderNumber: o.order_number || `ORD-${o.id}`,
							customerId: o.customer_id,
							customerName: o.customer?.name || "Customer",
							village: o.customer?.address ? o.customer.address.split(",")[0].trim() : "Stop",
							status: isOrderReady ? "packed" : o.status,
							createdAt: o.created_at,
							isReady: isOrderReady,
							isEligibleForTrip: true,
						};
					}),
				});
			}

			return definedRouteResults;
		}),

	listAllTrips: roleProcedure(["admin", "manager"])
		.input(
			z.object({
				branchId: z.number().optional(),
				status: z.string().optional(),
			}),
		)
		.query(async ({ input, ctx }) => {
			return await db.query.deliveryTrips.findMany({
				with: {
					route: true,
					driver: {
						columns: { id: true, name: true, email: true, image: true },
					},
					loader: {
						columns: { id: true, name: true, email: true, image: true },
					},
					vehicle: true,
					stops: {
						with: {
							customer: {
								columns: { id: true, name: true, phone: true, address: true },
							},
						},
						orderBy: (s, { asc }) => [asc(s.sequence)],
					},
				},
				orderBy: (t, { desc }) => [desc(t.created_at)],
			});
		}),

	cancelTrip: roleProcedure(["admin", "manager"])
		.input(z.object({ tripId: z.number() }))
		.mutation(async ({ input }) => {
			const trip = await db.query.deliveryTrips.findFirst({
				where: eq(deliveryTrips.id, input.tripId),
				with: { stops: true },
			});

			await db
				.update(deliveryTrips)
				.set({ status: "cancelled" })
				.where(eq(deliveryTrips.id, input.tripId));

			if (trip && trip.stops && trip.stops.length > 0) {
				const custIds = trip.stops.map((s) => s.customer_id).filter(Boolean);
				if (custIds.length > 0) {
					await db
						.update(orders)
						.set({
							driver_id: null,
							status: "confirmed",
						})
						.where(
							and(
								inArray(orders.customer_id, custIds),
								inArray(orders.status, [
									"ready_for_dispatch",
									"out_for_delivery",
								]),
							),
						);
				}
			}

			return { success: true };
		}),

	deleteTrip: roleProcedure(["admin", "manager"])
		.input(z.object({ tripId: z.number() }))
		.mutation(async ({ input }) => {
			const trip = await db.query.deliveryTrips.findFirst({
				where: eq(deliveryTrips.id, input.tripId),
				with: { stops: true },
			});

			const stops = await db.query.tripStops.findMany({
				where: eq(tripStops.trip_id, input.tripId),
			});
			const stopIds = stops.map((s) => s.id);
			if (stopIds.length > 0) {
				await db
					.delete(proofOfDeliveries)
					.where(inArray(proofOfDeliveries.trip_stop_id, stopIds));
			}
			await db.delete(gpsLogs).where(eq(gpsLogs.trip_id, input.tripId));
			await db
				.delete(deliveryStops)
				.where(eq(deliveryStops.trip_id, input.tripId));
			await db.delete(tripStops).where(eq(tripStops.trip_id, input.tripId));
			await db
				.delete(tripCollections)
				.where(eq(tripCollections.trip_id, input.tripId));
			await db.delete(deliveryTrips).where(eq(deliveryTrips.id, input.tripId));

			if (trip && trip.stops && trip.stops.length > 0) {
				const custIds = trip.stops.map((s) => s.customer_id).filter(Boolean);
				if (custIds.length > 0) {
					await db
						.update(orders)
						.set({
							driver_id: null,
							status: "confirmed",
						})
						.where(
							and(
								inArray(orders.customer_id, custIds),
								inArray(orders.status, [
									"ready_for_dispatch",
									"out_for_delivery",
								]),
							),
						);
				}
			}

			return { success: true };
		}),

	deleteRoute: roleProcedure(["admin", "manager"])
		.input(z.object({ routeId: z.number() }))
		.mutation(async ({ input }) => {
			await db.delete(routeStops).where(eq(routeStops.route_id, input.routeId));
			await db
				.update(deliveryTrips)
				.set({ route_id: null })
				.where(eq(deliveryTrips.route_id, input.routeId));
			await db
				.delete(deliveryRoutes)
				.where(eq(deliveryRoutes.id, input.routeId));
			return { success: true };
		}),

	updateRoute: roleProcedure(["admin", "manager"])
		.input(
			z.object({
				id: z.number(),
				name: z.string().min(1, "Route name is required"),
				description: z.string().optional(),
				branchId: z.number().optional(),
				stops: z.array(
					z.object({
						customerId: z.number().optional(),
						sequence: z.number().optional(),
						name: z.string().optional(),
						phone: z.string().optional(),
						address: z.string().optional(),
					}),
				),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			const branch = input.branchId || ctx.user?.branchId || 1;
			return await db.transaction(async (tx) => {
				// 1. Update route name and description
				const cleanedName = cleanStopText(input.name);
				const cleanedDesc = cleanRouteDescription(input.description);

				const [updatedRoute] = await tx
					.update(deliveryRoutes)
					.set({
						name: cleanedName,
						description: cleanedDesc,
					})
					.where(eq(deliveryRoutes.id, input.id))
					.returning();

				// 2. Delete existing route stops for this route
				await tx.delete(routeStops).where(eq(routeStops.route_id, input.id));

				// 3. Resolve and re-insert stops
				const resolvedStops: { customerId: number; sequence: number }[] = [];
				const seenCustomers = new Set<number>();
				let currentSequence = 1;

				for (const stop of input.stops) {
					const resolvedCustId = await resolveCustomerForStop(
						tx,
						stop,
						branch,
						ctx.user?.id || "manager",
						input.id,
					);

					if (resolvedCustId && !seenCustomers.has(resolvedCustId)) {
						seenCustomers.add(resolvedCustId);
						resolvedStops.push({
							customerId: resolvedCustId,
							sequence: stop.sequence || currentSequence++,
						});
					}
				}

				if (resolvedStops.length > 0) {
					await tx.insert(routeStops).values(
						resolvedStops.map((stop) => ({
							route_id: input.id,
							customer_id: stop.customerId,
							sequence: stop.sequence,
						})),
					);
				}

				return updatedRoute;
			});
		}),

	clearAllRoutesAndTrips: roleProcedure(["admin", "manager"]).mutation(
		async () => {
			// Cascading cleanup of all delivery tracking, proof of deliveries, stops, trips, routes
			await db.delete(proofOfDeliveries);
			await db.delete(gpsLogs);
			await db.delete(tripCollections);
			await db.delete(deliveryStops);
			await db.delete(tripStops);
			await db.delete(deliveryTrips);
			await db.delete(routeStops);
			await db.delete(deliveryRoutes);
			return {
				success: true,
				message: "All routes and trips cleared successfully.",
			};
		},
	),

	optimizeRouteSequence: roleProcedure(["admin", "manager"])
		.input(z.object({ customerIds: z.array(z.number()) }))
		.mutation(async ({ input }) => {
			if (input.customerIds.length <= 1) return input.customerIds;

			// Fetch customers to get their coordinates
			const customersData = await db.query.customers.findMany({
				where: inArray(customers.id, input.customerIds),
				columns: { id: true, latitude: true, longitude: true },
			});

			// Haversine distance function
			const getDistance = (
				lat1: number,
				lon1: number,
				lat2: number,
				lon2: number,
			) => {
				const R = 6371; // Radius of the earth in km
				const dLat = (lat2 - lat1) * (Math.PI / 180);
				const dLon = (lon2 - lon1) * (Math.PI / 180);
				const a =
					Math.sin(dLat / 2) * Math.sin(dLat / 2) +
					Math.cos(lat1 * (Math.PI / 180)) *
						Math.cos(lat2 * (Math.PI / 180)) *
						Math.sin(dLon / 2) *
						Math.sin(dLon / 2);
				const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
				return R * c; // Distance in km
			};

			// Default coordinates if missing (Mumbai center)
			const parseCoord = (c: string | null) =>
				c ? Number.parseFloat(c) : 19.076;
			const parseLon = (c: string | null) =>
				c ? Number.parseFloat(c) : 72.8777;

			// Implement Nearest Neighbor TSP Algorithm
			let unvisited = [...customersData];
			const optimizedIds: number[] = [];

			// Start from the first selected customer (or we could use branch coordinates)
			let current =
				unvisited.find((c) => c.id === input.customerIds[0]) || unvisited[0];
			optimizedIds.push(current.id);
			unvisited = unvisited.filter((c) => c.id !== current.id);

			while (unvisited.length > 0) {
				let nearestIdx = 0;
				let minDistance = Number.POSITIVE_INFINITY;

				for (let i = 0; i < unvisited.length; i++) {
					const node = unvisited[i];
					const dist = getDistance(
						parseCoord(current.latitude),
						parseLon(current.longitude),
						parseCoord(node.latitude),
						parseLon(node.longitude),
					);
					if (dist < minDistance) {
						minDistance = dist;
						nearestIdx = i;
					}
				}

				current = unvisited[nearestIdx];
				optimizedIds.push(current.id);
				unvisited.splice(nearestIdx, 1);
			}

			return optimizedIds;
		}),

	createTripDirect: roleProcedure(["admin", "manager"])
		.input(
			z.object({
				driverId: z.string(),
				vehicleId: z.number().nullable().optional(),
				orderIds: z.array(z.number()).optional(),
				stops: z.array(
					z.object({
						customerId: z.number().nullable().optional(),
						sequence: z.number().nullable().optional(),
						name: z.string().nullable().optional(),
						phone: z.string().nullable().optional(),
						address: z.string().nullable().optional(),
						notes: z.string().nullable().optional(),
					}),
				),
				routeName: z.string().nullable().optional(),
				loaderId: z.string().nullable().optional(),
				branchId: z.number().nullable().optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			const database = (ctx as any).db || db;
			const branch = input.branchId || ctx.user?.branchId || 1;
			try {
				return await database.transaction(async (tx) => {
					// Process stops and auto-create customers for new address/phone stops
					const resolvedStops: { customerId: number; sequence: number }[] = [];
					const seenCustomers = new Set<number>();
					let currentSequence = 1;

					for (const s of input.stops) {
						const resolvedCustId = await resolveCustomerForStop(
							tx,
							s,
							branch,
							ctx.user?.id || "manager",
						);

						if (resolvedCustId && !seenCustomers.has(resolvedCustId)) {
							seenCustomers.add(resolvedCustId);
							resolvedStops.push({
								customerId: resolvedCustId,
								sequence: s.sequence || currentSequence++,
							});
						}
					}

					let createdRouteId: number | null = null;
					if (input.routeName) {
						const cleanedRouteName = cleanStopText(input.routeName);
						const existingRoute = await tx.query.deliveryRoutes.findFirst({
							where: and(
								eq(deliveryRoutes.branch_id, branch),
								eq(deliveryRoutes.name, cleanedRouteName),
							),
						});
						if (existingRoute) {
							createdRouteId = existingRoute.id;
						} else if (
							!cleanedRouteName.startsWith("Trip ") &&
							!cleanedRouteName.startsWith("Quick Trip ")
						) {
							const [route] = await tx
								.insert(deliveryRoutes)
								.values({
									name: cleanedRouteName,
									branch_id: branch || null,
								})
								.returning();
							createdRouteId = route.id;

							if (resolvedStops.length > 0) {
								await tx.insert(routeStops).values(
									resolvedStops.map((s) => ({
										route_id: route.id,
										customer_id: s.customerId,
										sequence: s.sequence,
									})),
								);
							}
						}
					}

					// Create the direct trip
					const [trip] = await tx
						.insert(deliveryTrips)
						.values({
							route_id: createdRouteId,
							driver_id: input.driverId,
							vehicle_id: input.vehicleId || null,
							loader_id: input.loaderId || null,
							status: input.driverId ? "ready_for_loading" : "pending",
						})
						.returning();

					// 4. Create trip stops
					if (resolvedStops.length > 0) {
						await tx.insert(tripStops).values(
							resolvedStops.map((s) => ({
								trip_id: trip.id,
								customer_id: s.customerId,
								sequence: s.sequence,
								status: "pending",
							})),
						);
					}

					// 5. Update assigned orders with driver_id
					try {
						let driverStaffId: number | null = null;
						if (tx.query && (tx.query as any).staff) {
							const staffRow = await (tx.query as any).staff.findFirst({
								where: (s: any, { eq, or }: any) =>
									or(
										eq(s.email, input.driverId),
										sql`LOWER(TRIM(${s.email})) = LOWER(TRIM(${input.driverId}))`,
										eq(s.staff_code, input.driverId),
										sql`LOWER(TRIM(${s.name})) = LOWER(TRIM(${input.driverId}))`,
									),
							});
							if (staffRow) {
								driverStaffId = staffRow.id;
							}
						}
						if (driverStaffId === null && tx.query && (tx.query as any).user) {
							const userRow = await (tx.query as any).user.findFirst({
								where: (u: any, { eq, or }: any) =>
									or(
										eq(u.id, input.driverId),
										sql`LOWER(TRIM(${u.email})) = LOWER(TRIM(${input.driverId}))`,
									),
							});
							if (userRow && (tx.query as any).staff) {
								const staffMatch = await (tx.query as any).staff.findFirst({
									where: (s: any, { eq, or }: any) =>
										or(
											eq(s.email, userRow.email),
											sql`LOWER(TRIM(${s.email})) = LOWER(TRIM(${userRow.email}))`,
											sql`LOWER(TRIM(${s.name})) = LOWER(TRIM(${userRow.name}))`,
										),
								});
								if (staffMatch) {
									driverStaffId = staffMatch.id;
								}
							}
						}
						if (
							driverStaffId === null &&
							!isNaN(Number(input.driverId)) &&
							Number(input.driverId) > 0
						) {
							driverStaffId = Number(input.driverId);
						}

						if (input.orderIds && input.orderIds.length > 0) {
							await tx
								.update(orders)
								.set({
									...(driverStaffId !== null
										? { driver_id: driverStaffId }
										: {}),
									status: "ready_for_loading",
								})
								.where(inArray(orders.id, input.orderIds));
						} else if (resolvedStops.length > 0) {
							const custIds = resolvedStops.map((s) => s.customerId);
							await tx
								.update(orders)
								.set({
									...(driverStaffId !== null
										? { driver_id: driverStaffId }
										: {}),
									status: "ready_for_loading",
								})
								.where(
									and(
										inArray(orders.customer_id, custIds),
										inArray(orders.status, [
											"confirmed",
											"processing",
											"packed",
											"ready_for_dispatch",
											"ready_for_loading",
										]),
									),
								);
						}
					} catch (e) {
						// Non-critical background sync
					}

					return trip;
				});
			} catch (err: any) {
				const fs = require("fs");
				const path = require("path");
				const errorLog = `
=========================================
TIMESTAMP: ${new Date().toISOString()}
ERROR MESSAGE: ${err.message}
ERROR CODE: ${err.code}
ERROR DETAIL: ${err.detail}
ERROR CONSTRAINT: ${err.constraint}
ERROR TABLE: ${err.table}
=========================================
`;
				fs.appendFileSync(
					path.join(process.cwd(), "scratch/error-details.txt"),
					errorLog,
				);
				throw err;
			}
		}),

	assignVehicleAndDriver: roleProcedure(["admin", "manager"])
		.input(
			z.object({
				tripId: z.number(),
				driverId: z.string(),
				vehicleId: z.number(),
				loaderId: z.string().optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			const [trip] = await db
				.update(deliveryTrips)
				.set({
					driver_id: input.driverId,
					vehicle_id: input.vehicleId,
					loader_id: input.loaderId || null,
					status: "ready_for_loading",
				})
				.where(eq(deliveryTrips.id, input.tripId))
				.returning();

			try {
				let driverStaffId: number | null = null;
				if (db.query && (db.query as any).staff) {
					const staffRow = await (db.query as any).staff.findFirst({
						where: (s: any, { eq, or }: any) =>
							or(
								eq(s.email, input.driverId),
								sql`LOWER(TRIM(${s.email})) = LOWER(TRIM(${input.driverId}))`,
								eq(s.staff_code, input.driverId),
								sql`LOWER(TRIM(${s.name})) = LOWER(TRIM(${input.driverId}))`,
							),
					});
					if (staffRow) {
						driverStaffId = staffRow.id;
					}
				}
				if (driverStaffId === null && db.query && (db.query as any).user) {
					const userRow = await (db.query as any).user.findFirst({
						where: (u: any, { eq, or }: any) =>
							or(
								eq(u.id, input.driverId),
								sql`LOWER(TRIM(${u.email})) = LOWER(TRIM(${input.driverId}))`,
							),
					});
					if (userRow && (db.query as any).staff) {
						const staffMatch = await (db.query as any).staff.findFirst({
							where: (s: any, { eq, or }: any) =>
								or(
									sql`LOWER(TRIM(${s.email})) = LOWER(TRIM(${userRow.email}))`,
									sql`LOWER(TRIM(${s.name})) = LOWER(TRIM(${userRow.name}))`,
								),
						});
						if (staffMatch) {
							driverStaffId = staffMatch.id;
						}
					}
				}

				const stops = await db.query.tripStops.findMany({
					where: eq(tripStops.trip_id, input.tripId),
				});
				const custIds = stops
					.map((s) => s.customer_id)
					.filter(Boolean) as number[];
				if (custIds.length > 0) {
					await db
						.update(orders)
						.set({
							...(driverStaffId !== null ? { driver_id: driverStaffId } : {}),
						})
						.where(
							and(
								inArray(orders.customer_id, custIds),
								notInArray(orders.status, ["delivered", "cancelled"]),
							),
						);
				}
			} catch (e) {
				console.warn("[assignVehicleAndDriver] driver sync warning:", e);
			}

			return trip;
		}),

	addItemsToDeliveryOrder: protectedProcedure
		.input(
			z.object({
				orderId: z.number(),
				items: z.array(
					z.object({
						productId: z.number(),
						quantity: z.number(),
						price: z.number(),
					}),
				),
			}),
		)
		.mutation(async ({ input }) => {
			const { orderId, items } = input;

			// 1. Insert new items
			for (const item of items) {
				await db.insert(orderItems).values({
					order_id: orderId,
					product_id: item.productId,
					quantity: item.quantity,
					price: item.price.toString(),
				});
			}

			// 2. Recalculate total amount
			const allItems = await db.query.orderItems.findMany({
				where: eq(orderItems.order_id, orderId),
			});

			const newTotal = allItems.reduce(
				(acc, curr) => acc + Number(curr.price) * curr.quantity,
				0,
			);

			await db
				.update(orders)
				.set({ total_amount: newTotal.toString() })
				.where(eq(orders.id, orderId));

			return { success: true, newTotal };
		}),

	dispatchTrip: roleProcedure(["admin", "manager"])
		.input(z.object({ tripId: z.number() }))
		.mutation(async ({ input, ctx }) => {
			const database = (ctx as any).db || db;
			const [trip] = await database
				.select()
				.from(deliveryTrips)
				.where(eq(deliveryTrips.id, input.tripId));

			if (!trip) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: `Trip #${input.tripId} not found`,
				});
			}

			// Strict Gate: A trip must be verified and marked as "loaded" by the loader before it can be dispatched
			if (trip.status !== "loaded") {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: `Trip #${input.tripId} cannot be dispatched yet. It must first be physically loaded and verified by the warehouse loader (Current status: "${trip.status}").`,
				});
			}

			// Update trip status to active (dispatched out for delivery)
			await database
				.update(deliveryTrips)
				.set({
					status: "active",
					start_time: new Date(),
					dispatched_at: new Date(),
					dispatched_by_id: ctx.user?.id || "manager",
					updated_at: new Date(),
				})
				.where(eq(deliveryTrips.id, input.tripId));

			// Fetch all trip stops to resolve customer IDs
			const stops = await database
				.select({ customerId: tripStops.customer_id })
				.from(tripStops)
				.where(eq(tripStops.trip_id, input.tripId));

			const customerIds = stops.map((s: any) => s.customerId).filter(Boolean);

			// Update all orders for customers in this trip to out_for_delivery
			if (customerIds.length > 0) {
				await database
					.update(orders)
					.set({ status: "out_for_delivery" })
					.where(
						and(
							inArray(orders.customer_id, customerIds),
							notInArray(orders.status, [
								"delivered",
								"cancelled",
								"out_for_delivery",
							]),
						),
					);
			}

			// Also update any orders directly assigned to this driver that are still ready_for_dispatch
			if (trip.driver_id) {
				try {
					// Resolve numeric staff ID for the driver
					const driverUser = await db.query.user.findFirst({
						where: (u, { eq, or }) =>
							or(
								eq(u.id, trip.driver_id),
								sql`LOWER(TRIM(${u.email})) = LOWER(TRIM(${trip.driver_id}))`,
								sql`LOWER(TRIM(${u.name})) = LOWER(TRIM(${trip.driver_id}))`,
							),
						columns: { id: true, email: true, name: true },
					});

					if (driverUser) {
						// Find linked staff record
						const driverStaff = await db.query.staff.findFirst({
							where: (s, { or }) =>
								or(
									sql`LOWER(TRIM(${s.email})) = LOWER(TRIM(${driverUser.email ?? ""}))`,
									sql`LOWER(TRIM(${s.name})) = LOWER(TRIM(${driverUser.name ?? ""}))`,
								),
							columns: { id: true },
						});

						if (driverStaff) {
							// Update driver-assigned orders that are ready_for_dispatch to out_for_delivery
							await database
								.update(orders)
								.set({ status: "out_for_delivery" })
								.where(
									and(
										eq(orders.driver_id, driverStaff.id),
										notInArray(orders.status, [
											"delivered",
											"cancelled",
											"out_for_delivery",
										]),
									),
								);
						}
					}
				} catch (driverOrderSyncErr) {
					console.warn(
						"[dispatchTrip] Driver order sync error (non-critical):",
						driverOrderSyncErr,
					);
				}
			}

			// Dispatch notification to Driver
			try {
				await dispatchNotification({
					type: "info",
					priority: "high",
					title: `Trip #${input.tripId} Dispatched`,
					message: `Manager has dispatched Trip #${input.tripId}. You are now Out for Delivery!`,
					branchId: (ctx.user?.branchId as number) || 1,
					channels: ["in_app"],
					referenceType: "trips",
					referenceId: input.tripId,
					metadata: {
						trip_id: input.tripId,
						driver_id: trip.driver_id,
						dispatched_by: ctx.user?.name || ctx.user?.email || "manager",
					},
				});
			} catch (e) {
				// Notification failure is non-critical
			}

			return { success: true, tripId: input.tripId, status: "active" };
		}),
});
