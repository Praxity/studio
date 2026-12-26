export function getFileExtension(filename: string): string {
	const normalized = filename.toLowerCase();
	const dotIndex = normalized.lastIndexOf(".");
	if (dotIndex === -1 || dotIndex === normalized.length - 1) {
		return "";
	}
	return normalized.slice(dotIndex + 1);
}

function normalizeDesktopPath(path: string): string {
	return path.replace(/\\/g, "/").replace(/\/+$/, "");
}

export function isDesktopSubPath(parentPath: string, childPath: string): boolean {
	const normalizedParent = normalizeDesktopPath(parentPath);
	const normalizedChild = normalizeDesktopPath(childPath);
	return normalizedChild === normalizedParent || normalizedChild.startsWith(`${normalizedParent}/`);
}
