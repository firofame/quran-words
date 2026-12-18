import { describe, expect, it } from "vitest";
import { REVIEW_KEY, saveCards } from "../../src/hooks/use-review-cards";
import { FREQUENT_WORDS } from "../../src/lib/frequent-words";
import { chapters } from "../../src/lib/quran";
import {
	countWaiting,
	gradeWord,
	mergeReviewCards,
	NEW_WORDS_PER_DAY,
	nextWord,
	orderNewWords,
	parseReviewCards,
	REVIEW_GAPS,
	sameReviewCards,
	wordForm,
} from "../../src/lib/review";
import type { NewWord, ReviewCards } from "../../src/lib/review";

const DAY = 864e5;
const NOW = new Date(2026, 11, 15, 12).getTime();
const words: NewWord[] = ["قُل", "مَا", "مِن", "هُو", "كُلّ", "إِذ", "لَم"].map((form, index) => ({ form, chapter: 2, verse: index + 1, word: 1 }));

describe("word forms", () => {
	it("ignore case endings, the joining shadda and recitation signs", () => {
		expect(new Set(["مِنْ", "مِنَ", "مِّن", "مِنۢ"].map(wordForm))).toEqual(new Set(["مِن"]));
		expect(wordForm("ٱللَّهُ")).toBe(wordForm("ٱللَّهِ"));
		expect(wordForm("فِيهِۚ")).toBe(wordForm("فِيهِ"));
	});

	it("keep different words apart", () => {
		expect(wordForm("مَنْ")).not.toBe(wordForm("مِنْ"));
		expect(wordForm("إِنَّ")).not.toBe(wordForm("إِنْ"));
		expect(wordForm("كُنتُ")).not.toBe(wordForm("كُنتَ"));
	});

	it("of the frequent words are unique, valid and in real ayahs", () => {
		expect(new Set(FREQUENT_WORDS.map(word => word.form)).size).toBe(FREQUENT_WORDS.length);
		for (const word of FREQUENT_WORDS) expect(word.verse >= 1 && word.verse <= chapters[word.chapter - 1].verses, word.form).toBe(true);
		const all = FREQUENT_WORDS.reduce<ReviewCards>((cards, word) => gradeWord(cards, word, true, NOW), {});
		expect(parseReviewCards(all, NOW)).toEqual(all);
	});
});

describe("the review schedule", () => {
	it("offers a day's new words and then stops until tomorrow", () => {
		let cards: ReviewCards = {};
		for (let count = 0; count < NEW_WORDS_PER_DAY; count++) {
			expect(countWaiting(cards, words, NOW)).toBe(NEW_WORDS_PER_DAY - count);
			const word = nextWord(cards, words, NOW)!;
			expect(word).toEqual(words[count]);
			cards = gradeWord(cards, word, true, NOW);
		}
		expect(nextWord(cards, words, NOW)).toBeNull();
		expect(countWaiting(cards, words, NOW)).toBe(0);
		// Tomorrow the picked words are recalled first, then more new ones come.
		for (const word of words.slice(0, NEW_WORDS_PER_DAY)) {
			expect(nextWord(cards, words, NOW + DAY)).toEqual(word);
			cards = gradeWord(cards, word, true, NOW + DAY);
		}
		expect(nextWord(cards, words, NOW + DAY)).toEqual(words[5]);
	});

	it("brings a forgotten word back in the same sitting, after the others", () => {
		let cards = gradeWord({}, words[0], false, NOW);
		expect(nextWord(cards, words, NOW)).toEqual(words[1]);
		expect(nextWord(cards, [], NOW)).toEqual(words[0]);
		cards = gradeWord(cards, words[0], true, NOW);
		expect(nextWord(cards, [], NOW)).toBeNull();
		expect(nextWord(cards, [], NOW + DAY)).toEqual(words[0]);
	});

	it("waits longer after each recall and starts again when forgotten", () => {
		let now = NOW;
		let cards = gradeWord({}, words[0], false, now);
		for (const gap of [...REVIEW_GAPS.slice(1), REVIEW_GAPS.at(-1)!]) {
			cards = gradeWord(cards, words[0], true, now);
			expect(nextWord(cards, [], now + (gap - 1) * DAY)).toBeNull();
			now += gap * DAY;
			expect(nextWord(cards, [], now)).toEqual(words[0]);
		}
		expect(gradeWord(cards, words[0], false, now)[words[0].form].level).toBe(0);
	});

	it("reviews due words before new ones, the longest waiting first", () => {
		let cards = gradeWord({}, words[0], true, NOW - 4 * DAY);
		cards = gradeWord(cards, words[1], true, NOW - 10 * DAY);
		expect(nextWord(cards, words, NOW)).toEqual(words[1]);
	});

	it("learns common words from the ayahs just read first, in those ayahs", () => {
		const read = [{ ...words[3], chapter: 18, verse: 10, word: 4 }, { form: "نَادِر", chapter: 18, verse: 10, word: 5 }];
		const order = orderNewWords(words, read);
		expect(order[0]).toEqual(read[0]);
		expect(order.slice(1)).toEqual(words.filter(word => word !== words[3]));
	});
});

describe("saved and synced reviews", () => {
	it("drop invalid cards and clamp times from the future", () => {
		const good = gradeWord({}, words[0], true, NOW);
		const card = good[words[0].form];
		expect(parseReviewCards({ ...good, hello: card, "مَا": { ...card, level: 99 }, "مِن": { ...card, verse: 900 }, "هُو": null }, NOW)).toEqual(good);
		expect(parseReviewCards({ "قُل": { ...card, at: card.at + 999 } }, NOW)).toEqual(good);
		expect(parseReviewCards(undefined, NOW)).toEqual({});
	});

	it("merge to each word's latest review, whichever side merges", () => {
		const a = gradeWord(gradeWord({}, words[0], true, NOW), words[1], true, NOW);
		const b = gradeWord(gradeWord(a, words[0], false, NOW + 5000), words[2], true, NOW);
		const merged = mergeReviewCards(a, b);
		expect(sameReviewCards(merged, mergeReviewCards(b, a))).toBe(true);
		expect(merged).toEqual(b);
		expect(mergeReviewCards(b, a)).toBe(b);
		expect(sameReviewCards(a, b)).toBe(false);
	});

	it("keep what another open tab has saved", () => {
		const saved = new Map<string, string>();
		const storage = { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => void saved.set(key, value) };
		const first = gradeWord({}, words[0], true, NOW - 7 * DAY);
		const second = gradeWord({}, words[1], true, NOW - 7 * DAY);
		expect(saveCards(storage, first)).toBe(first);
		const both = saveCards(storage, second);
		expect(both).toEqual({ ...first, ...second });
		expect(JSON.parse(saved.get(REVIEW_KEY)!)).toEqual(both);
		expect(saveCards(storage, both)).toBe(both);
		saved.set(REVIEW_KEY, "{broken");
		expect(saveCards(storage, first)).toBe(first);
	});
});
