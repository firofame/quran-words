import { useCallback, useEffect, useRef, useState } from "react";
import { Notice } from "./components/Notice";
import type { NoticeState } from "./components/Notice";
import { READER_URL, ReviewPage } from "./components/ReviewPage";
import { SyncCard } from "./components/SyncCard";
import { useReviewCards } from "./hooks/use-review-cards";
import { useVerseAudio } from "./hooks/use-verse-audio";
import { useWordsSync } from "./hooks/use-words-sync";
import { loadTranslation, TRANSLATION_FILE } from "./lib/quran";
import { createWordRepository } from "./lib/word-by-word";

const wordRepository = createWordRepository();
const dark = globalThis.matchMedia?.("(prefers-color-scheme: dark)");

/** Follows the system's light or dark theme. */
function useSystemTheme() {
	useEffect(() => {
		const apply = () => {
			const theme = dark?.matches ? "dark" : "light";
			document.documentElement.dataset.theme = theme;
			document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#0d171c" : "#f8f1e4");
		};
		apply();
		dark?.addEventListener("change", apply);
		return () => dark?.removeEventListener("change", apply);
	}, []);
}

export function App() {
	useSystemTheme();
	const [notice, setNotice] = useState<NoticeState | null>(null);
	const noticeTimer = useRef<number | undefined>(undefined);
	const notify = useCallback((message: string, persistent = false) => {
		window.clearTimeout(noticeTimer.current);
		setNotice({ message, persistent });
		if (!persistent) noticeTimer.current = window.setTimeout(() => setNotice(null), 5000);
	}, []);

	const onStorageError = useCallback(() => notify("Browser storage is unavailable. Your answers won't be saved on this device.", true), [notify]);
	const { cards, grade, merge } = useReviewCards(onStorageError);
	const sync = useWordsSync(cards, merge);
	const { audioRef, status: audioStatus, play, toggle, stop } = useVerseAudio(notify);

	const [translation, setTranslation] = useState<string[][] | null>(null);
	useEffect(() => {
		loadTranslation(TRANSLATION_FILE).then(setTranslation, error => console.warn("Unable to load the translation:", error));
	}, []);

	return (
		<>
			<Notice notice={notice} />
			<main id="main">
				{sync.settled
					? <ReviewPage
						cards={cards}
						position={sync.reading}
						translation={translation}
						loadWords={wordRepository.load}
						audioRef={audioRef}
						audioStatus={audioStatus}
						onPlay={play}
						onToggleAudio={toggle}
						onStopAudio={stop}
						onGrade={grade}
					/>
					: <div className="loading-state" role="status"><span className="loading-dot"></span>Opening your words…</div>}
				<div className="secondary-page words-footer">
					<SyncCard email={sync.email} status={sync.status} onLink={sync.link} onStop={sync.stop} />
					<p className="muted-copy"><a href={READER_URL}>Open the Quran reader</a></p>
				</div>
			</main>
			<audio preload="none" crossOrigin="anonymous" hidden ref={audioRef} />
		</>
	);
}
