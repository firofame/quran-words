import { useEffect, useMemo, useState } from "react";
import type { RefObject } from "react";
import { wordAt } from "../lib/words";
import type { AyahWords } from "../lib/word-by-word";
import type { VerseAudioStatus } from "./use-verse-audio";

type WordTimes = readonly (readonly [number, number])[];

/**
 * The index into `times` of the word being heard, read from the audio's
 * position every frame while it plays; null without times.
 */
function useWordAt(audioRef: RefObject<HTMLAudioElement | null>, times: WordTimes | null, playing: boolean): number | null {
	// The word is kept with the times it indexes, so a word from the previous
	// ayah is never read against the next ayah's times.
	const [heard, setHeard] = useState<{ times: WordTimes; word: number | null } | null>(null);
	useEffect(() => {
		const audio = audioRef.current;
		if (!audio || !times) return;
		let frame = 0;
		const update = () => {
			const word = wordAt(times, audio.currentTime);
			setHeard(heard => (heard?.times === times && heard.word === word ? heard : { times, word }));
		};
		update();
		if (!playing) return;
		const tick = () => {
			update();
			frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(frame);
	}, [audioRef, times, playing]);
	return times && heard?.times === times ? heard.word : null;
}

function playingKey(status: VerseAudioStatus | null): string | null {
	return status ? `${status.position.chapter}:${status.position.verse}` : null;
}

/**
 * Follows the Arabic recitation word by word. Returns the position of the
 * word being recited, or null.
 */
export function useRecitedWord(audioRef: RefObject<HTMLAudioElement | null>, status: VerseAudioStatus | null, words: AyahWords | null): number | null {
	const matches = !!words && words.timings.length > 0 && playingKey(status) === `${words.chapter}:${words.verse}`;
	const timings = matches ? words.timings : null;
	const times = useMemo(() => timings?.map(timing => [timing.start, timing.end] as const) ?? null, [timings]);
	const index = useWordAt(audioRef, times, matches && status?.state === "playing");
	return index === null || !timings ? null : timings[index].position;
}
