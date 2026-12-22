import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { AyahWordGrid } from "./AyahWordGrid";
import { Icon } from "./Icon";
import { useRecitedWord } from "../hooks/use-followed-word";
import { verseAudioLabel } from "../hooks/use-verse-audio";
import type { VerseAudioStatus } from "../hooks/use-verse-audio";
import { meaningChoices } from "../lib/choices";
import { FREQUENT_WORDS } from "../lib/frequent-words";
import { chapters, TRANSLATION_LANGUAGE } from "../lib/quran";
import type { Position } from "../lib/quran";
import { countWaiting, nextWord } from "../lib/review";
import type { NewWord, ReviewCards } from "../lib/review";
import type { AyahWords } from "../lib/word-by-word";

type LoadWords = (position: Position) => Promise<AyahWords>;

interface ReviewPageProps {
	cards: ReviewCards;
	translation: string[][] | null;
	loadWords: LoadWords;
	audioRef: RefObject<HTMLAudioElement | null>;
	audioStatus: VerseAudioStatus | null;
	onPlay: (position: Position) => void;
	onToggleAudio: (position: Position) => void;
	onStopAudio: () => void;
	onGrade: (word: NewWord, knew: boolean) => void;
	/** Shown at the end of the heading row. */
	headerAction?: ReactNode;
}

/** The daily word review. */
export function ReviewPage({ cards, translation, loadWords, audioRef, audioStatus, onPlay, onToggleAudio, onStopAudio, onGrade, headerAction }: ReviewPageProps) {

	// The shown word stays until it is answered, even if a sync brings in other reviews.
	const [current, setCurrent] = useState<NewWord | null>(null);
	const showNext = useCallback(() => {
		// New words come most frequent first.
		setCurrent(shown => shown ?? nextWord(cards, FREQUENT_WORDS, Date.now()));
	}, [cards]);
	// Chosen before painting, so "Done" never flashes between two words.
	useLayoutEffect(showNext, [showNext]);
	// An app left open on "Done for today" has new words when it is opened again on a later day.
	useEffect(() => {
		const onVisibilityChange = () => {
			if (document.visibilityState === "visible") showNext();
		};
		document.addEventListener("visibilitychange", onVisibilityChange);
		return () => document.removeEventListener("visibilitychange", onVisibilityChange);
	}, [showNext]);

	const waiting = countWaiting(cards, FREQUENT_WORDS, Date.now());
	const answer = (word: NewWord, knew: boolean) => {
		onStopAudio();
		onGrade(word, knew);
		setCurrent(null);
	};
	return (
		<section id="review-page" className="secondary-page review-page">
			<header className="review-heading">
				<h1>Words</h1>
				<div className="review-heading-end">
					{current && <span className="review-count">{`${waiting} left today`}</span>}
					{headerAction}
				</div>
			</header>
			{!current && (
				<div className="page-card empty-state" role="status">
					<h3>Done for today</h3>
					<p>{Object.keys(cards).length} words learned so far. They will return as you start to forget them.</p>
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
