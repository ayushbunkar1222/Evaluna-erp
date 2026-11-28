export async function register() {
	// Only run demo seed in local development if explicitly enabled
	if (
		process.env.NEXT_RUNTIME === "nodejs" &&
		process.env.NODE_ENV === "development" &&
		process.env.ENABLE_DEV_SEED === "true"
	) {
		try {
			const { seed } = await import("@/lib/db/seed");
			await seed();
		} catch (err) {
			console.warn("⚠️ Seed skipped:", (err as Error).message);
		}
	}
}
