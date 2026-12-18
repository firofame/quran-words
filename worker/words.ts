/**
 * Word sync: `PUT /api/words/<code>` merges the sent cards into the stored
 * ones and returns them, with where the reader last was.
 *
 * The code comes from the reader's email sign-in, and the SYNC KV namespace is
 * the reader's own: cards live under `words:<hash>`, next to the reader's
 * progress under `sync:<hash>`, which is only read here for its position.
 * The first sync also takes any cards the reader stored before the split.
 * Only PUT exists, so a missing key is never read before its first write
 * (KV caches a miss for up to a minute). KV only sees the code's hash, and
 * writes happen only when the merge changes something.
 */

import { mergeReviewCards, parseReviewCards, sameReviewCards } from "../src/lib/review.ts";
import type { ReviewCards } from "../src/lib/review.ts";
import { parseReading, SYNC_CODE_PATTERN } from "../src/lib/sync.ts";
import type { WordsReply } from "../src/lib/sync.ts";

/** Every reviewed word, at about 100 bytes a word (MAX_REVIEW_CARDS). */
export const MAX_BODY_BYTES = 512 * 1024;
/** Cards left unsynced this long are forgotten; every write renews them. */
const TTL_SECONDS = 400 * 24 * 60 * 60;

const headers = { "cache-control": "no-store" };
const error = (message: string, status: number) => Response.json({ error: message }, { status, headers });

async function codeHash(code: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code));
	return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

/** Reads the body as text, refusing anything over the size cap without reading it all. */
async function readBody(request: Request): Promise<string | null> {
	if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) return null;
	const text = await new Response(request.body).text();
	return new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES ? null : text;
}

export async function handleWords(request: Request, env: Env): Promise<Response> {
	const code = new URL(request.url).pathname.slice("/api/words/".length);
	if (!SYNC_CODE_PATTERN.test(code)) return error("Not found", 404);
	if (request.method !== "PUT") return Response.json({ error: "Method not allowed" }, { status: 405, headers: { ...headers, allow: "PUT" } });

	const { success } = await env.SYNC_LIMITER.limit({ key: request.headers.get("cf-connecting-ip") ?? "unknown" });
	if (!success) return error("Too many requests", 429);

	const body = await readBody(request);
	if (body === null) return error("Too large", 413);
	let payload: unknown;
	try {
		payload = JSON.parse(body);
	} catch {
		return error("Invalid JSON", 400);
	}
	const now = Date.now();
	const incoming = parseReviewCards((payload as { cards?: unknown } | null)?.cards, now);

	const hash = await codeHash(code);
	// A KV failure throws (a 500) rather than read as empty, so a push never replaces cards it could not read.
	const [storedRaw, progress] = await Promise.all([
		env.SYNC.get<{ cards?: unknown }>(`words:${hash}`, "json"),
		env.SYNC.get<{ review?: unknown }>(`sync:${hash}`, "json"),
	]);
	// Before the split the reader kept the cards in its own progress.
	const stored: ReviewCards = storedRaw ? parseReviewCards(storedRaw.cards, now) : parseReviewCards(progress?.review, now);
	const cards = mergeReviewCards(stored, incoming);
	if (!storedRaw || !sameReviewCards(stored, cards)) {
		await env.SYNC.put(`words:${hash}`, JSON.stringify({ cards }), { expirationTtl: TTL_SECONDS });
	}
	const reply: WordsReply = { cards, reading: parseReading(progress) };
	return Response.json(reply, { headers });
}
