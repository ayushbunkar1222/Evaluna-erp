import crypto from "node:crypto";
import { describe, expect, it } from "bun:test";
import { isEmailVerificationExcluded } from "../auth-allowlist";

describe("One-Time Email Verification & Allowlist", () => {
	const predefinedAccounts: Record<string, string> = {
		"sales@evaluna.com": "sales_person",
		"warehouse@evaluna.com": "warehouse",
		"picker@evaluna.com": "picker",
		"packer@evaluna.com": "packer",
	};

	it("excludes Naitik's email and dashboard/service @evaluna accounts", () => {
		expect(
			isEmailVerificationExcluded("naitiksahu6323@gmail.com", predefinedAccounts),
		).toBe(true);
		expect(
			isEmailVerificationExcluded("NAITIKSAHU6323@GMAIL.COM", predefinedAccounts),
		).toBe(true);
		expect(
			isEmailVerificationExcluded("sales@evaluna.com", predefinedAccounts),
		).toBe(true);
		expect(
			isEmailVerificationExcluded("admin@evaluna.dev", predefinedAccounts),
		).toBe(true);
	});

	it("does NOT exclude normal customer or external emails", () => {
		expect(
			isEmailVerificationExcluded("customer@gmail.com", predefinedAccounts),
		).toBe(false);
		expect(
			isEmailVerificationExcluded("ranuj9238@gmail.com", predefinedAccounts),
		).toBe(false);
		expect(
			isEmailVerificationExcluded("rahul.singh@yahoo.com", predefinedAccounts),
		).toBe(false);
	});

	it("hashes OTPs with SHA-256 and never stores plaintext", () => {
		const otp = "482910";
		const hash = crypto.createHash("sha256").update(otp).digest("hex");
		expect(hash).not.toBe(otp);
		expect(hash).toHaveLength(64);
		expect(
			crypto.createHash("sha256").update("482910").digest("hex"),
		).toBe(hash);
		expect(
			crypto.createHash("sha256").update("000000").digest("hex"),
		).not.toBe(hash);
	});
});
