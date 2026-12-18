import { describe, expect, it } from "vitest";
import { CHOICE_COUNT, meaningChoices, meaningsOverlap } from "../../src/lib/choices";
import { FREQUENT_WORDS } from "../../src/lib/frequent-words";

describe("meaning choices", () => {
	it("give every word the right meaning once, among wrong ones that differ from it and each other", () => {
		for (const { form, meaning } of FREQUENT_WORDS) {
			const choices = meaningChoices(form, meaning, FREQUENT_WORDS);
			expect(choices, form).toHaveLength(CHOICE_COUNT);
			expect(choices.filter(choice => choice === meaning), form).toHaveLength(1);
			for (const [index, choice] of choices.entries()) {
				for (const other of choices.slice(index + 1)) expect(meaningsOverlap(choice, other), `${choice} / ${other}`).toBe(false);
			}
		}
	});

	it("do not always put the right meaning in the same place", () => {
		const { form, meaning } = FREQUENT_WORDS[0];
		const places = new Set(Array.from({ length: 100 }, () => meaningChoices(form, meaning, FREQUENT_WORDS).indexOf(meaning)));
		expect(places.size).toBe(CHOICE_COUNT);
	});

	it("treat near-identical meanings as the same answer", () => {
		expect(meaningsOverlap("(of) Allah", "Allah")).toBe(true);
		expect(meaningsOverlap("Indeed", "Surely")).toBe(true);
		expect(meaningsOverlap("the earth", "(the) earth")).toBe(true);
		expect(meaningsOverlap("(is) a Path", "(find) a way")).toBe(true);
		expect(meaningsOverlap("Our Signs", "Our Verses")).toBe(true);
		expect(meaningsOverlap("the heaven", "the heavens")).toBe(true);
		expect(meaningsOverlap("But when", "Then when")).toBe(true);
		expect(meaningsOverlap("from", "in")).toBe(false);
	});

	it("never offer a word's usual meaning as wrong where its ayah gives it another", () => {
		for (const [form, meaning, usual] of [["عَلَىٰ", "about", "on"], ["مَآ", "not", "What"], ["بِه", "in [it]", "with it"]]) {
			for (let count = 0; count < 50; count++) {
				const choices = meaningChoices(form, meaning, FREQUENT_WORDS);
				expect(choices).toHaveLength(CHOICE_COUNT);
				expect(choices.filter(choice => choice !== meaning && meaningsOverlap(choice, usual)), form).toEqual([]);
			}
		}
	});
});
