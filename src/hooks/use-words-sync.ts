import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { mergeReviewCards, sameReviewCards } from "../lib/review";
import type { ReviewCards } from "../lib/review";
import { normalizeSyncEmail, parseWordsReply, SYNC_CODE_PATTERN } from "../lib/sync";
import type { WordsReply } from "../lib/sync";
import { isObject } from "../lib/util";

/** Where this device keeps its sync code, its email and the cards the server last had. */
export const SYNC_KEY = "quran-words:sync:v1";
/** After an answer, cards are sent at most this often (KV allows few writes a day). */
const PUSH_INTERVAL_MS = 60_000;
/** Coming back to the page checks for reviews from other devices at most this often. */
const PULL_INTERVAL_MS = 15_000;
const REQUEST_TIMEOUT_MS = 10_000;
/** Browsers refuse a keepalive request with a body over 64 KiB. */
const KEEPALIVE_MAX_BYTES = 60_000;

export type SyncStatus = "off" | "syncing" | "synced" | "offline";

interface SyncMeta {
	code: string;
	email: string;
	/** What the server had after the last successful request. */
	remote: ReviewCards | null;
	reading: WordsReply["reading"];
}

function loadMeta(): SyncMeta | null {
	try {
		const value: unknown = JSON.parse(globalThis.localStorage.getItem(SYNC_KEY) ?? "null");
		if (!isObject(value) || typeof value.code !== "string" || !SYNC_CODE_PATTERN.test(value.code) || typeof value.email !== "string") return null;
		const saved = parseWordsReply({ cards: value.remote, reading: value.reading }, Date.now() + 365 * 864e5);
		return { code: value.code, email: normalizeSyncEmail(value.email), remote: value.remote ? saved?.cards ?? null : null, reading: saved?.reading ?? null };
	} catch {
		return null;
	}
}

function saveMeta(meta: SyncMeta | null) {
	try {
		if (meta) globalThis.localStorage.setItem(SYNC_KEY, JSON.stringify(meta));
		else globalThis.localStorage.removeItem(SYNC_KEY);
	} catch {
		// Without storage, sync still works until the page closes.
	}
}

/**
 * Opt-in sync of the cards through `/api/words/<code>`, with the code from the
 * reader's email sign-in. Every request sends this device's cards and gets
 * back everything merged, with where the reader is. Cards are sent when the
 * page opens or comes back into view, a minute after an answer, and as the
 * page is hidden. Failures are silent and retried later.
 */
export function useWordsSync(cards: ReviewCards, onRemoteCards: (cards: ReviewCards) => void) {
	const [initialMeta] = useState(loadMeta);
	const metaRef = useRef<SyncMeta | null>(initialMeta);
	const [email, setEmail] = useState<string | null>(initialMeta?.email ?? null);
	const [status, setStatus] = useState<SyncStatus>(initialMeta ? "syncing" : "off");
	const [reading, setReading] = useState<WordsReply["reading"]>(initialMeta?.reading ?? null);
	/** False until the first request after opening has answered or failed, so new words can wait for the reading position. */
	const [settled, setSettled] = useState(!initialMeta);

	const latest = useRef({ cards, onRemoteCards });
	useLayoutEffect(() => {
		latest.current = { cards, onRemoteCards };
	});
	const pushTimer = useRef<number | undefined>(undefined);
	const lastSyncAt = useRef(0);
	const inFlight = useRef(0);

	const hasUnsent = useCallback(() => {
		const remote = metaRef.current?.remote;
		return !remote || !sameReviewCards(mergeReviewCards(remote, latest.current.cards), remote);
	}, []);

	const sync = useCallback(async (keepalive = false): Promise<void> => {
		const meta = metaRef.current;
		if (!meta) return;
		window.clearTimeout(pushTimer.current);
		pushTimer.current = undefined;
		lastSyncAt.current = Date.now();
		inFlight.current++;
		setStatus("syncing");
		try {
			const body = JSON.stringify({ cards: latest.current.cards });
			const response = await fetch(`/api/words/${meta.code}`, {
				method: "PUT",
				headers: { "content-type": "application/json" },
				body,
				cache: "no-store",
				keepalive: keepalive && new Blob([body]).size <= KEEPALIVE_MAX_BYTES,
				signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
			});
			// Sync was stopped or the code changed while this request was out.
			if (metaRef.current?.code !== meta.code) return;
			const reply = response.ok ? parseWordsReply(await response.json(), Date.now() + 365 * 864e5) : null;
			if (!reply) throw new Error(`Sync request failed (${response.status}).`);
			meta.remote = reply.cards;
			meta.reading = reply.reading;
			saveMeta(meta);
			setReading(reply.reading);
			latest.current.onRemoteCards(reply.cards);
			if (inFlight.current === 1) setStatus("synced");
		} catch {
			if (metaRef.current?.code === meta.code && inFlight.current === 1) setStatus("offline");
		} finally {
			inFlight.current--;
			setSettled(true);
		}
	}, []);

	// An answer is sent a little later, so a sitting of answers is one write.
	useEffect(() => {
		if (!email || pushTimer.current !== undefined || !hasUnsent()) return;
		const wait = Math.max(0, lastSyncAt.current + PUSH_INTERVAL_MS - Date.now());
		pushTimer.current = window.setTimeout(() => void sync(), wait);
	}, [cards, email, hasUnsent, sync]);

	useEffect(() => {
		if (!email) return;
		void sync();
		const onVisibilityChange = () => {
			if (document.visibilityState === "hidden") {
				// Leaving the page sends what is waiting, even if the page then closes.
				if (hasUnsent()) void sync(true);
			} else if (Date.now() - lastSyncAt.current >= PULL_INTERVAL_MS) {
				void sync();
			}
		};
		const onOnline = () => void sync();
		document.addEventListener("visibilitychange", onVisibilityChange);
		window.addEventListener("online", onOnline);
		return () => {
			document.removeEventListener("visibilitychange", onVisibilityChange);
			window.removeEventListener("online", onOnline);
			window.clearTimeout(pushTimer.current);
			pushTimer.current = undefined;
		};
	}, [email, hasUnsent, sync]);

	/** Joins the code handed over by email sign-in. Returns why it could not be used, or null once linked. */
	const link = useCallback((code: string, viaEmail: string): string | null => {
		if (!SYNC_CODE_PATTERN.test(code)) return "The server didn't return a usable sync code. Try again.";
		const meta: SyncMeta = { code, email: normalizeSyncEmail(viaEmail), remote: null, reading: null };
		metaRef.current = meta;
		saveMeta(meta);
		setStatus("syncing");
		setEmail(meta.email);
		return null;
	}, []);

	/** Stops syncing on this device; its cards stay here. */
	const stop = useCallback(() => {
		metaRef.current = null;
		saveMeta(null);
		setStatus("off");
		setEmail(null);
		setReading(null);
	}, []);

	return { email, status, reading, settled, link, stop };
}
