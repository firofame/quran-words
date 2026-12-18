/**
 * Word review: which Arabic words are being learned, when each is due, and
 * how copies from two devices merge. A word that is recalled comes back after
 * a longer gap each time; a forgotten one starts again.
 */

// The Worker imports this file through sync-state, so it only imports with explicit extensions.
import { QuranData } from "./quran-data.ts";
import { isObject } from "./util.ts";

/** One place a word occurs: the ayah, and the word's 1-based position in it. */
export interface WordPlace {
	chapter: number;
	verse: number;
	word: number;
}

export interface ReviewCard extends WordPlace {
	/** How many gaps the word has passed: an index into REVIEW_GAPS. */
	level: number;
	/** When it was last reviewed, in seconds since the epoch. */
	at: number;
	/** When it was first reviewed, in seconds since the epoch. */
	added: number;
}

/** A word that can be learned next, keyed by its form. */
export interface NewWord extends WordPlace {
	form: string;
}

/** A word that can be learned, with the ayahs its reviews move between, as [chapter, verse, word]. */
export interface LearnableWord extends NewWord {
	places?: readonly (readonly [number, number, number])[];
}

/**
 * Where a word returns: the ayah after the one it was last reviewed in, so
 * each review meets it in a different context. Without other places it stays.
 */
export function nextPlace(card: WordPlace, places: LearnableWord["places"]): WordPlace {
	if (!places?.length) return card;
	const index = places.findIndex(([chapter, verse, word]) => chapter === card.chapter && verse === card.verse && word === card.word);
	const [chapter, verse, word] = places[(index + 1) % places.length];
	return { chapter, verse, word };
}

/** Every word being learned, keyed by its form (see `wordForm`). */
export type ReviewCards = Readonly<Record<string, ReviewCard>>;

/** Days until a word returns, by level. Level 0 was forgotten and returns in the same sitting. */
export const REVIEW_GAPS = [0, 1, 3, 7, 16, 35, 90, 180];
export const NEW_WORDS_PER_DAY = 5;
/** Bounds what one sync code can store. */
export const MAX_REVIEW_CARDS = 4000;

const MARKS = "ً-ْٰ";

/**
 * The form that makes two occurrences the same word. Pause marks, the joining
 * shadda on the first letter and the case ending are dropped, so مِنْ, مِنَ and
 * مِّن are one word, while مَنْ stays another.
 */
export function wordForm(arabic: string): string {
	const form = arabic
		.normalize("NFC")
		.replace(/ۡ/g, "ْ")
		.replace(/ٱ/g, "ا")
		// Letters, vowel marks and the dagger alif stay; everything else is a recitation sign.
		.replace(/[^ء-غف-ْٰ]/g, "")
		.replace(new RegExp(`^([ء-ي][${MARKS}]*?)ّ`), "$1");
	// After a final ت the vowel is the person: كُنتُ "I was", كُنتَ "you were".
	return /ت[َُِ]$/.test(form) ? form : form.replace(/[ً-ِْ]+(ّ?)$/, "$1");
}

/** The local calendar day of a time, as a day number. */
function localDay(milliseconds: number): number {
	return Math.floor((milliseconds - new Date(milliseconds).getTimezoneOffset() * 60_000) / 864e5);
}

/** The local day a word is due. */
function dueDay(card: ReviewCard): number {
	return localDay(card.at * 1000) + REVIEW_GAPS[card.level];
}

/** How many more new words today's allowance holds. */
export function newWordsLeft(cards: ReviewCards, now: number): number {
	const today = localDay(now);
	const added = Object.values(cards).filter(card => localDay(card.added * 1000) === today).length;
	return Math.max(0, NEW_WORDS_PER_DAY - added);
}

/** How many words are waiting: those due, and the new ones left for today. */
export function countWaiting(cards: ReviewCards, words: readonly NewWord[], now: number): number {
	const today = localDay(now);
	const due = Object.values(cards).filter(card => dueDay(card) <= today).length;
	const unseen = words.filter(word => !Object.hasOwn(cards, word.form)).length;
	return due + Math.min(newWordsLeft(cards, now), unseen);
}

/**
 * The next word to review, or null when the day's words are done: words that
 * came due, longest waiting first, then new words, then the ones forgotten in
 * this sitting.
 */
export function nextWord(cards: ReviewCards, words: readonly LearnableWord[], now: number): NewWord | null {
	const today = localDay(now);
	const due = Object.entries(cards)
		.filter(([, card]) => dueDay(card) <= today)
		.map(([form, card]) => ({ form, card, again: localDay(card.at * 1000) >= today }))
		.sort((a, b) => Number(a.again) - Number(b.again)
			|| (a.again ? 0 : dueDay(a.card) - dueDay(b.card))
			|| a.card.at - b.card.at);
	// A word that came due moves on to its next ayah; one forgotten in this sitting stays in the same ayah.
	const placesOf = new Map(words.map(word => [word.form, word.places]));
	const place = ({ form, card, again }: (typeof due)[number]): NewWord => {
		const { chapter, verse, word } = again ? card : nextPlace(card, placesOf.get(form));
		return { form, chapter, verse, word };
	};
	if (due[0] && !due[0].again) return place(due[0]);
	const unseen = newWordsLeft(cards, now) > 0 ? words.find(word => !Object.hasOwn(cards, word.form)) : undefined;
	if (unseen) return { form: unseen.form, chapter: unseen.chapter, verse: unseen.verse, word: unseen.word };
	return due[0] ? place(due[0]) : null;
}

/** Saves whether a word was recalled, or its meaning picked. */
export function gradeWord(cards: ReviewCards, { form, chapter, verse, word }: NewWord, knew: boolean, now: number): ReviewCards {
	const seconds = Math.floor(now / 1000);
	const card = Object.hasOwn(cards, form) ? cards[form] : null;
	// Always later than the last review, so this answer wins every merge.
	const at = card ? Math.max(seconds, card.at + 1) : seconds;
	const level = !knew ? 0 : Math.min((card?.level ?? 0) + 1, REVIEW_GAPS.length - 1);
	return { ...cards, [form]: { chapter, verse, word, level, at, added: card?.added ?? seconds } };
}

const whole = (value: unknown, min: number, max: number): value is number =>
	typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;

const FORM = /^[ء-ْٰ]{1,40}$/;

/** Keeps the valid cards and leaves out the rest. Times later than `now` are clamped to it. */
export function parseReviewCards(raw: unknown, now: number): ReviewCards {
	if (!isObject(raw)) return {};
	const seconds = Math.floor(now / 1000);
	const cards: Record<string, ReviewCard> = {};
	for (const [form, value] of Object.entries(raw)) {
		if (!FORM.test(form) || !isObject(value)) continue;
		const { chapter, verse, word, level, at, added } = value;
		if (!whole(chapter, 1, 114) || !whole(verse, 1, QuranData.Sura[chapter][1]) || !whole(word, 1, 200)) continue;
		if (!whole(level, 0, REVIEW_GAPS.length - 1) || !whole(at, 1, Number.MAX_SAFE_INTEGER) || !whole(added, 1, Number.MAX_SAFE_INTEGER)) continue;
		cards[form] = { chapter, verse, word, level, at: Math.min(at, seconds), added: Math.min(added, seconds) };
	}
	return limitCards(cards);
}

/** Keeps the most recently reviewed cards when there are too many. */
function limitCards(cards: Record<string, ReviewCard>): ReviewCards {
	const entries = Object.entries(cards);
	if (entries.length <= MAX_REVIEW_CARDS) return cards;
	return Object.fromEntries(entries.sort(([a, x], [b, y]) => y.at - x.at || (a < b ? -1 : 1)).slice(0, MAX_REVIEW_CARDS));
}

const cardFields = ({ at, level, added, chapter, verse, word }: ReviewCard) => [at, level, added, chapter, verse, word];

/** Below 0 when `a` gives way to `b`; 0 only when they are the same. */
function compareCards(a: ReviewCard, b: ReviewCard): number {
	const other = cardFields(b);
	return cardFields(a).map((value, index) => value - other[index]).find(difference => difference !== 0) ?? 0;
}

/** Each word keeps its latest review. Returns `a` itself when `b` adds nothing. */
export function mergeReviewCards(a: ReviewCards, b: ReviewCards): ReviewCards {
	const newer = Object.entries(b).filter(([form, card]) => !Object.hasOwn(a, form) || compareCards(a[form], card) < 0);
	return newer.length === 0 ? a : limitCards({ ...a, ...Object.fromEntries(newer) });
}

export function sameReviewCards(a: ReviewCards, b: ReviewCards): boolean {
	if (a === b) return true;
	const forms = Object.keys(a);
	return forms.length === Object.keys(b).length && forms.every(form => Object.hasOwn(b, form) && compareCards(a[form], b[form]) === 0);
}
