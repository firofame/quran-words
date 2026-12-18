export interface NoticeState {
	message: string;
	persistent: boolean;
}

/**
 * The live region stays in the page while it is empty: screen readers only
 * announce changes to a region they already know, so one that appears along
 * with its message is often read silently.
 */
export function Notice({ notice }: { notice: NoticeState | null }) {
	return (
		<div className="notice-region" role="status" aria-live="polite" aria-atomic="true">
			{notice && <div id="notice" className="notice">{notice.message}</div>}
		</div>
	);
}
