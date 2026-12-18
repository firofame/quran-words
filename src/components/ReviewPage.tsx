import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { AyahWordGrid } from "./AyahWordGrid";
import { Icon } from "./Icon";
import { useRecitedWord } from "../hooks/use-followed-word";
import { verseAudioLabel } from "../hooks/use-verse-audio";
import type { VerseAudioStatus } from "../hooks/use-verse-audio";
import { meaningChoices } from "../lib/choices";
import { FREQUENT_WORDS } from "../lib/frequent-words";
import { chapters, TRANSLATION_LANGUAGE } from "../lib/quran";
import type { Position } from "../lib/quran";
import { countWaiting, nextWord, orderNewWords, wordForm } from "../lib/review";
import type { NewWord, ReviewCards } from "../lib/review";
import type { AyahWords } from "../lib/word-by-word";

/** How many ayahs, up to the current one, count as just read. */
const READ_AYAHS = 5;
/** A longer ayah is too much to read for one word, so its words use their usual example instead. */
const MAX_AYAH_WORDS = 20;
/** Reviewing does not wait longer than this for the ayahs just read. */
const READ_TIMEOUT_MS = 4000;
/** Where the Quran reader lives: new words come from what is read there. */
export const READER_URL = "https://quran.firofame.workers.dev/";

type LoadWords = (position: Position) => Promise<AyahWords>;

/** The words of the ayahs just read, the latest ayah first. */
async function loadReadWords(position: Position, loadWords: LoadWords): Promise<NewWord[]> {
	const positions = Array.from({ length: Math.min(READ_AYAHS, position.verse) }, (_, index) => ({ chapter: position.chapter, verse: position.verse - index }));
	const loaded = await Promise.allSettled(positions.map(loadWords));
	return loaded.flatMap(result => result.status === "fulfilled" && result.value.words.length <= MAX_AYAH_WORDS
		? result.value.words.map(word => ({ form: wordForm(word.arabic), chapter: result.value.chapter, verse: result.value.verse, word: word.position }))
		: []);
}

interface ReviewPageProps {
	cards: ReviewCards;
	/** Where the reader is, so its words are learned first; null when unknown. */
	position: Position | null;
	translation: string[][] | null;
	loadWords: LoadWords;
	audioRef: RefObject<HTMLAudioElement | null>;
	audioStatus: VerseAudioStatus | null;
	onPlay: (position: Position) => void;
	onToggleAudio: (position: Position) => void;
	onStopAudio: () => void;
	onGrade: (word: NewWord, knew: boolean) => void;
}

/** The daily word review. */
export function ReviewPage({ cards, position, translation, loadWords, audioRef, audioStatus, onPlay, onToggleAudio, onStopAudio, onGrade }: ReviewPageProps) {
	const [newWords, setNewWords] = useState<NewWord[] | null>(null);
	const chapter = position?.chapter ?? 0;
	const verse = position?.verse ?? 0;
	useEffect(() => {
		let cancelled = false;
		const timeout = new Promise<NewWord[]>(resolve => window.setTimeout(() => resolve([]), READ_TIMEOUT_MS));
		const read = chapter ? Promise.race([loadReadWords({ chapter, verse }, loadWords), timeout]) : Promise.resolve([]);
		void read.then(words => {
			if (!cancelled) setNewWords(orderNewWords(FREQUENT_WORDS, words));
		});
		return () => { cancelled = true; };
	}, [chapter, verse, loadWords]);

	// The shown word stays until it is answered, even if a sync brings in other reviews.
	const [current, setCurrent] = useState<NewWord | null>(null);
	// Chosen before painting, so "Done" never flashes between two words.
	useLayoutEffect(() => {
		if (newWords) setCurrent(shown => shown ?? nextWord(cards, newWords, Date.now()));
	}, [newWords, cards]);

	const waiting = newWords ? countWaiting(cards, newWords, Date.now()) : 0;
	const answer = (word: NewWord, knew: boolean) => {
		onStopAudio();
		onGrade(word, knew);
		setCurrent(null);
	};
	return (
		<section id="review-page" className="secondary-page review-page">
			<header className="review-heading">
				<h1>Words</h1>
				{current && <span className="review-count">{`${waiting} left today`}</span>}
			</header>
			{!newWords && <div className="loading-state" role="status"><span className="loading-dot"></span>Opening your words…</div>}
			{newWords && !current && (
				<div className="page-card empty-state" role="status">
					<h3>Done for today</h3>
					<p>{Object.keys(cards).length} words learned so far. They will return as you start to forget them.</p>
					<a className="primary-button" href={READER_URL}>Read the Quran</a>
				</div>
			)}
			{current && (
				<WordCard
					// Each answer makes a new card, also when the same word returns at once.
					key={`${current.form}:${cards[current.form]?.at ?? 0}`}
					word={current}
					// A new or forgotten word gives little to recall, so its meaning is picked from a few.
					pick={(cards[current.form]?.level ?? 0) === 0}
					isNew={!Object.hasOwn(cards, current.form)}
					translation={translation?.[current.chapter - 1]?.[current.verse - 1] ?? null}
					loadWords={loadWords}
					audioRef={audioRef}
					audioStatus={audioStatus}
					onPlay={onPlay}
					onToggleAudio={onToggleAudio}
					onGrade={knew => answer(current, knew)}
				/>
			)}
		</section>
	);
}

interface WordCardProps {
	word: NewWord;
	/** Whether the meaning is picked from a few rather than recalled. */
	pick: boolean;
	isNew: boolean;
	translation: string | null;
	loadWords: LoadWords;
	audioRef: RefObject<HTMLAudioElement | null>;
	audioStatus: VerseAudioStatus | null;
	onPlay: (position: Position) => void;
	onToggleAudio: (position: Position) => void;
	onGrade: (knew: boolean) => void;
}

/** One word in its ayah: the meaning stays hidden until it has been recalled or picked. */
function WordCard({ word, pick, isNew, translation, loadWords, audioRef, audioStatus, onPlay, onToggleAudio, onGrade }: WordCardProps) {
	const { chapter, verse } = word;
	const [words, setWords] = useState<AyahWords | null>(null);
	const [failed, setFailed] = useState(false);
	const [attempt, setAttempt] = useState(0);
	const [revealed, setRevealed] = useState(false);
	/** The meanings to pick from; null when the word is recalled instead. */
	const [choices, setChoices] = useState<string[] | null>(null);
	/** The meaning that was picked, or null for "I don't know". */
	const [picked, setPicked] = useState<string | null>(null);
	const [pickAtOpen] = useState(pick);
	useEffect(() => {
		let cancelled = false;
		setFailed(false);
		loadWords({ chapter, verse }).then(
			loaded => {
				if (cancelled) return;
				setWords(loaded);
				const meaning = loaded.words.find(({ position }) => position === word.word)?.meaning;
				setChoices(pickAtOpen && meaning ? meaningChoices(word.form, meaning, FREQUENT_WORDS) : null);
				// The tap that opened this card lets the browser play its ayah.
				if (navigator.onLine) onPlay({ chapter, verse });
			},
			error => {
				if (cancelled) return;
				console.warn("Unable to load the word's ayah:", error);
				setFailed(true);
			},
		);
		return () => { cancelled = true; };
	}, [chapter, verse, word.form, word.word, pickAtOpen, attempt, loadWords, onPlay]);

	const recitedWord = useRecitedWord(audioRef, audioStatus, words);
	const answerRef = useRef<HTMLButtonElement | null>(null);
	const choicesRef = useRef<HTMLDivElement | null>(null);
	useEffect(() => {
		// Keeps the keyboard on the card: Space or Enter reveals, then answers.
		// Choices are focused as a group, which reads out the question, so a stray key never picks one.
		if (words) (answerRef.current ?? choicesRef.current)?.focus({ preventScroll: true });
	}, [words, revealed]);

	if (failed) {
		return (
			<div className="page-card empty-state" role="alert">
				<h3>This word couldn’t be opened.</h3>
				<p>Check your connection, then try again.</p>
				<button type="button" className="primary-button" onClick={() => setAttempt(count => count + 1)}>Try again</button>
			</div>
		);
	}
	if (!words) return <div className="loading-state" role="status"><span className="loading-dot"></span>Opening the ayah…</div>;

	const target = words.words.find(({ position }) => position === word.word);
	const correct = picked !== null && picked === target?.meaning;
	const choose = (choice: string | null) => {
		setPicked(choice);
		setRevealed(true);
	};
	const recitation = verseAudioLabel(audioStatus, word);
	return (
		<article className="page-card review-card">
			<div className="review-reference">
				<span>{chapters[chapter - 1].name} {chapter}:{verse}</span>
				{isNew && <span className="review-new">New word</span>}
				<button type="button" className="icon-button" onClick={() => onToggleAudio({ chapter, verse })} aria-label={recitation.text} title={recitation.text} disabled={recitation.kind === "loading"}>
					<Icon name={recitation.kind === "pause" ? "pause" : "play"} />
				</button>
			</div>
			<p id="review-question" className="review-question">
				What does <span className="review-word" lang="ar" dir="rtl">{target?.arabic ?? word.form}</span> mean?
			</p>
			<AyahWordGrid words={words} recitedWord={recitedWord} targetWord={word.word} showMeanings={revealed} />
			<div className="review-answer" aria-live="polite">
				{revealed && <>
					{choices && <p className="review-result">{correct ? "Correct" : picked === null ? "Now you know" : `You picked “${picked}”`}</p>}
					<p className="review-meaning" lang="en">{target?.meaning || "No meaning is available for this word."}</p>
					{translation && <p className="review-translation" lang={TRANSLATION_LANGUAGE}>{translation}</p>}
				</>}
			</div>
			{choices && !revealed ? <div key="choices" ref={choicesRef} className="review-actions review-choices" role="group" aria-labelledby="review-question" tabIndex={-1}>
				{choices.map(choice => <button key={choice} type="button" className="review-button" lang="en" onClick={() => choose(choice)}>{choice}</button>)}
				<button type="button" className="review-button review-button-quiet" onClick={() => choose(null)}>I don’t know</button>
			</div> : <div key="answers" className="review-actions">
				{choices
					? <button ref={answerRef} type="button" className="review-button review-button-main" onClick={() => onGrade(correct)}>Continue</button>
				: revealed
					? <>
						<button type="button" className="review-button" onClick={() => onGrade(false)}>Forgot</button>
						<button ref={answerRef} type="button" className="review-button review-button-main" onClick={() => onGrade(true)}>Knew it</button>
					</>
					: <button ref={answerRef} type="button" className="review-button review-button-main" onClick={() => setRevealed(true)}>Show meaning</button>}
			</div>}
		</article>
	);
}
