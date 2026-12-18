import { useCallback, useEffect, useState } from "react";
import { gradeWord, mergeReviewCards, parseReviewCards } from "../lib/review";
import type { NewWord, ReviewCards } from "../lib/review";

/** Where this device keeps the words being learned. */
export const REVIEW_KEY = "quran-words:review:v2";

type CardStorage = Pick<Storage, "getItem" | "setItem">;

function loadCards(): ReviewCards {
	try {
		return readCards(globalThis.localStorage);
	} catch (error) {
		console.error("Unable to read the saved word reviews:", error);
		return {};
	}
}

function readCards(storage: CardStorage): ReviewCards {
	return parseReviewCards(JSON.parse(storage.getItem(REVIEW_KEY) ?? "null"), Date.now());
}

/**
 * Saves the cards together with any newer ones another tab has saved, so two
 * open tabs never erase each other's reviews. Returns everything saved, which
 * is `cards` itself when the other tabs had nothing newer.
 */
export function saveCards(storage: CardStorage, cards: ReviewCards): ReviewCards {
	let saved: ReviewCards = {};
	try {
		saved = readCards(storage);
	} catch {
		// Unreadable reviews are replaced.
	}
	const all = mergeReviewCards(cards, saved);
	storage.setItem(REVIEW_KEY, JSON.stringify(all));
	return all;
}

/** The words being learned, saved in this browser after every change and shared with other open tabs. */
export function useReviewCards(onStorageError: () => void) {
	const [cards, setCards] = useState(loadCards);
	useEffect(() => {
		// Nothing is written before the first review.
		if (Object.keys(cards).length === 0) return;
		try {
			const all = saveCards(globalThis.localStorage, cards);
			if (all !== cards) setCards(current => mergeReviewCards(current, all));
		} catch (error) {
			console.error("Unable to save the word reviews:", error);
			onStorageError();
		}
	}, [cards, onStorageError]);
	const grade = useCallback((word: NewWord, knew: boolean) => {
		const now = Date.now();
		setCards(current => gradeWord(current, word, knew, now));
	}, []);
	const merge = useCallback((synced: ReviewCards) => setCards(current => mergeReviewCards(current, synced)), []);
	useEffect(() => {
		const onStorage = (event: StorageEvent) => {
			if (event.key === REVIEW_KEY) merge(loadCards());
		};
		window.addEventListener("storage", onStorage);
		return () => window.removeEventListener("storage", onStorage);
	}, [merge]);
	return { cards, grade, merge };
}
