/**
 * Centralized allowlist for accounts excluded from email verification.
 *
 * IMPORTANT: This allowlist ONLY excludes accounts from the one-time email
 * verification OTP requirement. Password authentication and all other
 * security checks remain strictly enforced.
 */

const EXCLUDED_EMAILS = new Set<string>([
	"naitiksahu6323@gmail.com",
]);

const EXCLUDED_DOMAINS = ["@evaluna.com", "@evaluna.dev"] as const;

function getEnvAllowlist(): string[] {
	const raw = process.env.AUTH_VERIFICATION_ALLOWLIST;
	if (!raw) return [];
	return raw
		.split(",")
		.map((e) => e.trim().toLowerCase())
		.filter(Boolean);
}

export function isEmailVerificationExcluded(
	email: string | null | undefined,
	predefinedAccounts?: Record<string, string>,
): boolean {
	if (!email) return false;
	const normalized = email.trim().toLowerCase();

	if (EXCLUDED_EMAILS.has(normalized)) return true;
	if (predefinedAccounts && predefinedAccounts[normalized]) return true;
	if (EXCLUDED_DOMAINS.some((domain) => normalized.endsWith(domain))) {
		return true;
	}
	if (getEnvAllowlist().includes(normalized)) return true;

	return false;
}
