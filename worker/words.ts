/**
 * Word sync: `PUT /api/words/<code>` merges the sent cards into the stored
 * ones and returns them. The code comes from email sign-in (sync-otp.ts).
 * Only PUT exists, so a missing key is never read before its first write
 * (KV caches a miss for up to a minute). KV only sees the code's hash, and
 * writes happen only when the merge changes something.
 */

import { mergeReviewCards, parseReviewCards, sameReviewCards } from "../src/lib/review.ts";
import type { ReviewCards } from "../src/lib/review.ts";
import { SYNC_CODE_PATTERN } from "../src/lib/sync.ts";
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
export async function readBody(request: Request, maxBytes = 4096): Promise<string | null> {
	if (Number(request.headers.get("content-length")) > maxBytes) return null;
	if (!request.body) return "";
	const reader = request.body.getReader();
	const chunks: Uint8Array[] = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.byteLength;
		if (size > maxBytes) {
			await reader.cancel();
			return null;
		}
		chunks.push(value);
	}
	const bytes = new Uint8Array(size);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return new TextDecoder().decode(bytes);
}

export async function handleWords(request: Request, env: Env): Promise<Response> {
	const code = new URL(request.url).pathname.slice("/api/words/".length);
	if (!SYNC_CODE_PATTERN.test(code)) return error("Not found", 404);
	if (request.method !== "PUT") return Response.json({ error: "Method not allowed" }, { status: 405, headers: { ...headers, allow: "PUT" } });

	const { success } = await env.SYNC_LIMITER.limit({ key: request.headers.get("cf-connecting-ip") ?? "unknown" });
	if (!success) return error("Too many requests", 429);

	const body = await readBody(request, MAX_BODY_BYTES);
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
	const storedRaw = (await env.SYNC.get(`words:${hash}`, "json")) as { cards?: unknown } | null;
	const stored: ReviewCards = storedRaw ? parseReviewCards(storedRaw.cards, now) : {};
	const cards = mergeReviewCards(stored, incoming);
	if (!storedRaw || !sameReviewCards(stored, cards)) {
		await env.SYNC.put(`words:${hash}`, JSON.stringify({ cards }), { expirationTtl: TTL_SECONDS });
	}
	const reply: WordsReply = { cards };
	return Response.json(reply, { headers });
}
