// Pure rule for automatic queue resumption: a stop recorded after the queue changed blocks it.

/** A stop recorded at or after the queue's last change forbids automatic resumption. */
export function stopBlocksResume(markerAt: unknown, updatedAt: number): boolean {
	return typeof markerAt === "number" && markerAt >= updatedAt;
}
