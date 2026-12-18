/**
 * What the word sync sends and gets back, and the sign-in formats. The Worker
 * imports this file too, so it only imports with explicit extensions.
 */
import { parseReviewCards } from "./review.ts";
import type { ReviewCards } from "./review.ts";
import { isObject } from "./util.ts";

/** Sync codes: 130 bits as 26 Crockford base32 characters, derived by the Worker from an email. */
export const SYNC_CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const SYNC_CODE_LENGTH = 26;
export const SYNC_CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{26}$/;

export interface WordsReply {
	cards: ReviewCards;
}

export function parseWordsReply(raw: unknown, now: number): WordsReply | null {
	return isObject(raw) ? { cards: parseReviewCards(raw.cards, now) } : null;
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
