import { describe, expect, it } from "vitest";
import { SELF, env } from "cloudflare:test";
import type { ReviewCard } from "../../src/lib/review";
import type { WordsReply } from "../../src/lib/sync";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** A fresh code, so no test sees another's cards. */
const createCode = () => Array.from(crypto.getRandomValues(new Uint8Array(26)), byte => ALPHABET[byte % 32]).join("");
const put = (code: string, body: unknown, ip = "198.51.100.1") => SELF.fetch(`https://words.example.com/api/words/${code}`, {
	method: "PUT",
	headers: { "content-type": "application/json", "cf-connecting-ip": ip },
	body: typeof body === "string" ? body : JSON.stringify(body),
});
async function hash(code: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code));
	return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}
const seconds = Math.floor(Date.now() / 1000);
const card = (level: number, at: number): ReviewCard => ({ chapter: 1, verse: 2, word: 1, level, at, added: seconds - 100 });

describe("word sync", () => {
	it("stores cards and returns them", async () => {
		const response = await put(createCode(), { cards: { الحمد: card(1, seconds - 10) } });
		expect(response.status).toBe(200);
		expect(response.headers.get("cache-control")).toBe("no-store");
		const reply = await response.json<WordsReply>();
		expect(Object.keys(reply.cards)).toHaveLength(1);
		expect(reply.reading).toBeNull();
	});

	it("keeps each word's latest review across devices", async () => {
		const code = createCode();
		await put(code, { cards: { الحمد: card(2, seconds - 50), لله: card(1, seconds - 40) } });
		const reply = await (await put(code, { cards: { الحمد: card(0, seconds - 5) } })).json<WordsReply>();
		expect(reply.cards["الحمد"].level).toBe(0);
		expect(reply.cards["لله"].level).toBe(1);
	});

	it("takes the reader's cards from before the split, and its position", async () => {
		const code = createCode();
		await env.SYNC.put(`sync:${await hash(code)}`, JSON.stringify({ v: 1, position: { chapter: 2, verse: 255, at: 1 }, lastRukuAt: null, streak: null, review: { الحمد: card(3, seconds - 60) } }));
		const reply = await (await put(code, { cards: {} })).json<WordsReply>();
		expect(reply.cards["الحمد"].level).toBe(3);
		expect(reply.reading).toEqual({ chapter: 2, verse: 255 });
		expect(await env.SYNC.get(`words:${await hash(code)}`, "json")).toEqual({ cards: reply.cards });
	});

	it("refuses other methods, bad codes and bad bodies", async () => {
		expect((await SELF.fetch(`https://words.example.com/api/words/${createCode()}`)).status).toBe(405);
		expect((await put("not-a-code", { cards: {} })).status).toBe(404);
		expect((await put(createCode(), "{")).status).toBe(400);
		expect((await put(createCode(), "x".repeat(600 * 1024))).status).toBe(413);
	});
});
