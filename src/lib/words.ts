/**
 * The word being recited at `time` seconds into the reading: the last word that
 * has started, so the highlight stays put through the pauses between words.
 */
export function wordAt(words: readonly (readonly [number, number])[], time: number): number | null {
	let low = 0;
	let high = words.length - 1;
	let found = -1;
	while (low <= high) {
		const middle = (low + high) >> 1;
		if (words[middle][0] <= time) {
			found = middle;
			low = middle + 1;
		} else {
			high = middle - 1;
		}
	}
	return found < 0 ? null : found;
}
