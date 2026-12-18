/** The ayahs and their chapters: just what the word review shows. */
import { QuranData } from "./quran-data";
import { cached } from "./util";

/** The one translation: Hilali & Khan, in English. */
export const TRANSLATION_FILE = "en.hilali.txt";
export const TRANSLATION_LANGUAGE = "en-US";

export interface Position {
	chapter: number;
	verse: number;
}

export interface Chapter {
	id: number;
	verses: number;
	name: string;
}

export const chapters: Chapter[] = QuranData.Sura.slice(1, 115).map((row, index) => ({ id: index + 1, verses: row[1], name: row[5] }));

/** Each chapter's ayah translations, in order. */
export function parseTranslation(text: string): string[][] {
	const result = chapters.map(() => [] as string[]);
	for (const line of text.split(/\r?\n/)) {
		if (!line.trim() || line.trimStart().startsWith("#")) continue;
		const match = /^(\d+)\|(\d+)\|(.+)$/.exec(line);
		if (!match) throw new Error("The translation contains an unreadable verse.");
		const chapter = Number(match[1]);
		const verse = Number(match[2]);
		if (!chapters[chapter - 1] || result[chapter - 1].length !== verse - 1) throw new Error("The translation is out of order.");
		result[chapter - 1].push(match[3]);
	}
	if (result.some((verses, index) => verses.length !== chapters[index].verses)) throw new Error("The translation is incomplete.");
	return result;
}

/** Loads the translation once; a failed load is tried again on the next call. */
export const loadTranslation = cached(async (file: string) => {
	const response = await fetch(`/${file}`);
	if (!response.ok) throw new Error(`Translation request failed (${response.status}).`);
	return parseTranslation(await response.text());
});
