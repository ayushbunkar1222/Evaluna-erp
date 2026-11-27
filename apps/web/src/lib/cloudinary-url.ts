/**
 * Injects Cloudinary on-the-fly delivery transformations (`f_auto,q_auto,w_<width>,c_limit`)
 * so product thumbnails serve lightweight WebP/AVIF directly from Cloudinary CDN
 * with zero Vercel image optimization compute.
 */
export function optimizeCloudinaryUrl(
	url: string | null | undefined,
	width = 400,
): string {
	if (!url) return "";
	const trimmed = url.trim();
	if (
		!trimmed.includes("res.cloudinary.com") ||
		!trimmed.includes("/image/upload/")
	) {
		return trimmed;
	}

	const marker = "/image/upload/";
	const idx = trimmed.indexOf(marker);
	if (idx === -1) return trimmed;

	const prefix = trimmed.slice(0, idx + marker.length);
	const rest = trimmed.slice(idx + marker.length);

	// Avoid double-injecting if a transformation segment is already present
	const firstSegment = rest.split("/")[0] || "";
	if (
		firstSegment.includes("f_") ||
		firstSegment.includes("q_") ||
		firstSegment.includes("w_") ||
		firstSegment.includes("c_")
	) {
		return trimmed;
	}

	return `${prefix}f_auto,q_auto,w_${width},c_limit/${rest}`;
}
