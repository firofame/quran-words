/**
 * What the word sync sends and gets back. The Worker imports this file too,
 * so it only imports with explicit extensions.
 */
import { QuranData } from "./quran-data.ts";
import { parseReviewCards } from "./review.ts";
import type { ReviewCards } from "./review.ts";
import { isObject } from "./util.ts";

/** Sync codes: 130 bits as 26 Crockford base32 characters, derived by the reader's Worker from an email. */
export const SYNC_CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{26}$/;

export interface WordsReply {
	cards: ReviewCards;
	/** Where the reader is, so new words come from the ayahs just read; null when it has not synced a position. */
	reading: { chapter: number; verse: number } | null;
}

/** The reader's synced position, from its progress as stored in KV; null when absent or invalid. */
export function parseReading(raw: unknown): WordsReply["reading"] {
	const position = isObject(raw) && isObject(raw.position) ? raw.position : null;
	if (!position) return null;
	const { chapter, verse } = position;
	if (typeof chapter !== "number" || !Number.isInteger(chapter) || chapter < 1 || chapter > 114) return null;
	if (typeof verse !== "number" || !Number.isInteger(verse) || verse < 1 || verse > QuranData.Sura[chapter][1]) return null;
	return { chapter, verse };
}

export function parseWordsReply(raw: unknown, now: number): WordsReply | null {
	if (!isObject(raw)) return null;
	return { cards: parseReviewCards(raw.cards, now), reading: parseReading({ position: raw.reading }) };
}

/** Trims and lowercases an email, so spelling it differently still signs in to the same account. */
export function normalizeSyncEmail(email: string): string {
	return email.trim().toLowerCase();
}

/** A basic sanity check: non-empty, one "@", and a dot in the domain after it. */
export function isValidSyncEmail(email: string): boolean {
	const normalized = normalizeSyncEmail(email);
	if (!normalized || /\s/.test(normalized)) return false;
	const at = normalized.indexOf("@");
	if (at <= 0 || at !== normalized.lastIndexOf("@")) return false;
	const domain = normalized.slice(at + 1);
	const dot = domain.indexOf(".");
	return dot > 0 && dot < domain.length - 1;
}
