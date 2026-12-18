import { useCallback, useRef, useState } from "react";
import { recitationUrl } from "../lib/word-by-word";
import type { Position } from "../lib/quran";

export type VerseAudioState = "loading" | "playing" | "paused";

export interface VerseAudioStatus {
	position: Position;
	state: VerseAudioState;
}

function sameAyah(status: VerseAudioStatus | null, position: Position): status is VerseAudioStatus {
	return !!status && status.position.chapter === position.chapter && status.position.verse === position.verse;
}

/**
 * Plays one ayah's recitation from the Quran.com CDN. Playback starts only
 * after the direct user action that called `play` or `toggle`.
 */
export function useVerseAudio(onError: (message: string) => void) {
	const audioRef = useRef<HTMLAudioElement | null>(null);
	const requestRef = useRef(0);
	const statusRef = useRef<VerseAudioStatus | null>(null);
	const [status, setStatus] = useState<VerseAudioStatus | null>(null);

	const applyStatus = useCallback((next: VerseAudioStatus | null) => {
		statusRef.current = next;
		setStatus(next);
	}, []);

	const stop = useCallback(() => {
		requestRef.current++;
		const audio = audioRef.current;
		if (!audio) return;
		audio.pause();
		audio.removeAttribute("src");
		audio.load();
		applyStatus(null);
	}, [applyStatus]);

	const start = useCallback((audio: HTMLAudioElement, request: number, position: Position) => {
		applyStatus({ position, state: "loading" });
		audio.play().then(() => {
			if (request === requestRef.current && sameAyah(statusRef.current, position)) applyStatus({ position, state: "playing" });
		}).catch(error => {
			if (request !== requestRef.current) return;
			applyStatus(null);
			// A card's automatic play is blocked when no tap came first (the app
			// opened straight to a card); the play button still works, so stay quiet.
			if (error instanceof DOMException && error.name === "NotAllowedError") return;
			console.warn("Unable to play the recitation:", error);
			onError("The recitation could not be opened. Check your connection and try again.");
		});
	}, [applyStatus, onError]);

	const play = useCallback((position: Position) => {
		const audio = audioRef.current;
		if (!audio) return;
		stop();
		const request = ++requestRef.current;
		audio.src = recitationUrl(position);
		audio.currentTime = 0;
		audio.onended = audio.onerror = () => {
			if (request === requestRef.current) applyStatus(null);
		};
		start(audio, request, position);
	}, [applyStatus, start, stop]);

	const toggle = useCallback((position: Position) => {
		const audio = audioRef.current;
		if (!audio) return;
		const current = statusRef.current;
		if (!sameAyah(current, position)) {
			play(position);
		} else if (current.state !== "paused") {
			audio.pause();
			applyStatus({ ...current, state: "paused" });
		} else {
			start(audio, requestRef.current, position);
		}
	}, [applyStatus, play, start]);

	return { audioRef, status, play, toggle, stop };
}

/** The button state for one ayah's recitation. */
export function verseAudioLabel(status: VerseAudioStatus | null, position: Position): { kind: "play" | "pause" | "loading"; text: string } {
	const verse = `${position.chapter}:${position.verse}`;
	if (sameAyah(status, position)) {
		if (status.state === "loading") return { kind: "loading", text: `Loading recitation for verse ${verse}` };
		if (status.state === "playing") return { kind: "pause", text: `Pause recitation for verse ${verse}` };
	}
	return { kind: "play", text: `Play recitation for verse ${verse}` };
}
