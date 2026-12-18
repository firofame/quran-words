import type { FrequentWord } from "./frequent-words";

/** How many meanings a word is picked from. */
export const CHOICE_COUNT = 4;

const ARTICLES = new Set(["a", "an", "the", "of", "is", "are", "was", "were", "be"]);
/** Words that Quran.com's meanings use for one another, or that a reader would, so neither can be a wrong answer to the other. */
const SYNONYMS = new Map([
	["indeed", "surely verily certainly"],
	["no", "not never without"],
	["on", "upon over"],
	["to", "for"],
	["it", "he him"],
	["who", "which what whoever whatever that those whom this these"],
	["if", "when"],
	["then", "so but"],
	["except", "besides"],
	["all", "every"],
	["some", "others"],
	["one", "anyone"],
	["thing", "anything"],
	["people", "man mankind nation"],
	["say", "said says"],
	["allah", "allahs god"],
	["do", "did"],
	["know", "knows"],
	["knower", "knowing aware"],
	["believe", "believes believed"],
	["denied", "disbelieved"],
	["understand", "perceive reason"],
	["come", "came comes"],
	["made", "created"],
	["wills", "intends"],
	["way", "path"],
	["sky", "heaven heavens"],
	["sign", "signs verses"],
	["example", "like"],
	["matter", "command"],
	["bounty", "favors"],
	["term", "time"],
	["end", "destination"],
	["fire", "hell hellfire"],
	["truth", "true truthful"],
	["merciful", "gracious"],
	["mighty", "powerful"],
	["righteous", "good doers"],
	["wrongdoers", "criminals"],
].flatMap(([word, others]) => others.split(" ").map(other => [other, word] as const)));

/** A meaning's words, without the words Quran.com adds in brackets. */
function tokens(meaning: string): string[] {
	const plain = meaning.replace(/\([^)]*\)/g, " ").toLowerCase().replace(/['’]/g, "").match(/[a-z]+/g);
	return plain ?? meaning.toLowerCase().match(/[a-z]+/g) ?? [];
}

function core(meaning: string): Set<string> {
	const all = tokens(meaning);
	const content = all.filter(token => !ARTICLES.has(token));
	return new Set((content.length > 0 ? content : all).map(token => SYNONYMS.get(token) ?? token));
}

/** Whether two meanings are too close for one to be a wrong answer to the other. */
export function meaningsOverlap(a: string, b: string): boolean {
	const [small, large] = [core(a), core(b)].sort((x, y) => x.size - y.size);
	return [...small].every(token => large.has(token));
}

/** A form without its madda, which only marks how the next word is joined: مَآ is مَا. */
const plainForm = (form: string) => form.normalize("NFC").replace(/آ/g, "ا");

/** How unlike the right answer a wrong one looks: lower is more believable. */
function distance(answer: string[], other: string[]): number {
	return (answer[0] === other[0] ? 0 : 2) + Math.abs(answer.length - other.length) * 1.5;
}

/**
 * The meanings to pick a word's from, shuffled, the right one among them.
 * Wrong ones read like the right one and come from about equally common words,
 * so a small word such as "from" stands among others of its kind. The word's
 * usual meaning is never a wrong one, even where its ayah gives it another.
 */
export function meaningChoices(form: string, meaning: string, frequent: readonly FrequentWord[], random: () => number = Math.random): string[] {
	const rank = Math.max(0, frequent.findIndex(word => word.form === form));
	const answer = tokens(meaning);
	const usual = frequent.filter(word => plainForm(word.form) === plainForm(form)).map(word => word.meaning);
	const ranked = frequent
		.map((word, index) => ({ word, score: distance(answer, tokens(word.meaning)) + Math.abs(index - rank) / 40 + random() * 2 }))
		.filter(({ word }) => !usual.some(known => meaningsOverlap(known, word.meaning)))
		.sort((a, b) => a.score - b.score);
	const choices = [meaning];
	for (const { word } of ranked) {
		if (choices.length === CHOICE_COUNT) break;
		if (!choices.some(choice => meaningsOverlap(choice, word.meaning))) choices.push(word.meaning);
	}
	for (let index = choices.length - 1; index > 0; index--) {
		const other = Math.floor(random() * (index + 1));
		[choices[index], choices[other]] = [choices[other], choices[index]];
	}
	return choices;
}
