/**
 * Email-code sign-in for progress sync.
 *
 * `POST /api/sync/otp/request` emails a 6-digit code (through Resend) and
 * stores only its hash in the SYNC KV. `POST /api/sync/otp/verify` checks a
 * code and returns the email's stable sync code: HMAC-SHA256 over the email
 * with a random server key kept in KV, mapped to the usual 26 Crockford
 * characters. No password, and no new secret besides RESEND_API_KEY: without
 * it the endpoints answer 503 and devices already syncing are unaffected. The code,
 * the email and the derived sync code are never logged.
 *
 * The server key is created on the first successful verify if absent. Two
 * verifies racing that first creation could each mint a different key and
 * the later write wins; for this single-user app that is benign, because
 * each response carries the code its own key derived.
 */

import { isObject } from "../src/lib/util.ts";
import { isValidSyncEmail, normalizeSyncEmail, SYNC_CODE_ALPHABET, SYNC_CODE_LENGTH } from "../src/lib/sync.ts";
import { readBody } from "./words.ts";

const OTP_TTL_SECONDS = 600;
const OTP_COOLDOWN_MS = 60_000;
const OTP_MAX_ATTEMPTS = 5;
const SERVER_KEY_KEY = "sync-server-key";
const EXPIRED_MESSAGE = "Code expired — request a new one";

const headers = { "cache-control": "no-store" };
const error = (message: string, status: number) => Response.json({ error: message }, { status, headers });
const encoder = new TextEncoder();

interface OtpRecord {
	hash: string;
	createdAt: number;
	attempts: number;
}

function parseRecord(value: unknown): OtpRecord | null {
	if (!isObject(value) || typeof value.hash !== "string" || typeof value.createdAt !== "number" || typeof value.attempts !== "number") return null;
	return { hash: value.hash, createdAt: value.createdAt, attempts: value.attempts };
}

async function sha256Hex(text: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", encoder.encode(text));
	return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

const otpKey = async (email: string): Promise<string> => `otp:${await sha256Hex(email)}`;

async function passesLimiter(request: Request, env: Env): Promise<boolean> {
	const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
	const { success } = await env.SYNC_LIMITER.limit({ key: ip });
	return success;
}

/** Parses a capped JSON body, or returns null when it is not an object. */
async function parseJsonBody(request: Request): Promise<Record<string, unknown> | null> {
	const body = await readBody(request);
	if (body === null) return null;
	try {
		const value: unknown = JSON.parse(body);
		return isObject(value) ? value : null;
	} catch {
		return null;
	}
}

function normalizedEmail(payload: Record<string, unknown> | null): string | null {
	if (!payload || typeof payload.email !== "string") return null;
	const email = normalizeSyncEmail(payload.email);
	return isValidSyncEmail(email) ? email : null;
}

function generateOtp(): string {
	// Rejection sampling avoids modulo bias: 2^32 is not a multiple of 10^6.
	for (;;) {
		const bytes = crypto.getRandomValues(new Uint8Array(4));
		const value = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
		if (value < 4_294_000_000) return String(value % 1_000_000).padStart(6, "0");
	}
}

/** Constant-time comparison of two hex hashes of the same length. */
function hashesEqual(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let index = 0; index < a.length; index++) diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
	return diff === 0;
}

function bytesToHex(bytes: Uint8Array): string {
	return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
	const bytes = new Uint8Array(hex.length / 2);
	for (let index = 0; index < bytes.length; index++) bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
	return bytes;
}

/** The stable, secret server key: random bytes created once and kept in KV. */
async function serverKeyBytes(env: Env): Promise<Uint8Array<ArrayBuffer>> {
	const existing = await env.SYNC.get(SERVER_KEY_KEY);
	if (existing && /^[0-9a-f]{64}$/i.test(existing)) return hexToBytes(existing);
	const bytes = crypto.getRandomValues(new Uint8Array(32));
	await env.SYNC.put(SERVER_KEY_KEY, bytesToHex(bytes));
	return bytes;
}

/** An email's sync code: HMAC bytes mapped to the sync code alphabet. */
async function syncCodeForEmail(env: Env, email: string): Promise<string> {
	const key = await crypto.subtle.importKey("raw", await serverKeyBytes(env), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
	const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(`quran-words-sync:${email}`));
	return Array.from(new Uint8Array(signature).slice(0, SYNC_CODE_LENGTH), byte => SYNC_CODE_ALPHABET[byte % 32]).join("");
}

async function handleOtpRequest(request: Request, env: Env): Promise<Response> {
	const email = normalizedEmail(await parseJsonBody(request));
	if (!email) return error("Enter a valid email address.", 400);
	if (!env.RESEND_API_KEY) return error("Email login is not set up yet", 503);

	const key = await otpKey(email);
	const now = Date.now();
	const existing = parseRecord(await env.SYNC.get(key, "json"));
	if (existing && now - existing.createdAt < OTP_COOLDOWN_MS) return error("Too many requests", 429);

	const otp = generateOtp();
	const record: OtpRecord = { hash: await sha256Hex(`${email}:${otp}`), createdAt: now, attempts: 0 };
	await env.SYNC.put(key, JSON.stringify(record), { expirationTtl: OTP_TTL_SECONDS });

	let sent = false;
	try {
		const response = await fetch("https://api.resend.com/emails", {
			method: "POST",
			headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
			body: JSON.stringify({
				from: "Quran Words <onboarding@resend.dev>",
				to: [email],
				subject: "Your Quran Words sign-in code",
				text: `Your sign-in code is ${otp}. It expires in 10 minutes. If you didn't request this, ignore this email.`,
			}),
		});
		sent = response.ok;
	} catch {
		sent = false;
	}
	if (!sent) {
		await env.SYNC.delete(key);
		return error("Couldn't send the code. Try again later.", 502);
	}
	return Response.json({ ok: true }, { headers });
}

async function handleOtpVerify(request: Request, env: Env): Promise<Response> {
	const payload = await parseJsonBody(request);
	const email = normalizedEmail(payload);
	if (!email) return error(EXPIRED_MESSAGE, 400);

	const key = await otpKey(email);
	const now = Date.now();
	const record = parseRecord(await env.SYNC.get(key, "json"));
	if (!record || now - record.createdAt > OTP_TTL_SECONDS * 1_000) return error(EXPIRED_MESSAGE, 400);
	if (record.attempts >= OTP_MAX_ATTEMPTS) {
		await env.SYNC.delete(key);
		return error(EXPIRED_MESSAGE, 400);
	}

	const candidate = typeof payload!.code === "string" ? payload!.code : "";
	// Only a six-digit string can match; anything else is a wrong code.
	const candidateHash = /^\d{6}$/.test(candidate) ? await sha256Hex(`${email}:${candidate}`) : "";
	if (!hashesEqual(candidateHash, record.hash)) {
		const attempts = record.attempts + 1;
		if (attempts >= OTP_MAX_ATTEMPTS) {
			await env.SYNC.delete(key);
		} else {
			// KV rejects expirationTtl below 60s; the createdAt check above still enforces the 600s expiry.
			const remaining = Math.max(60, Math.ceil((record.createdAt + OTP_TTL_SECONDS * 1_000 - now) / 1_000));
			await env.SYNC.put(key, JSON.stringify({ ...record, attempts }), { expirationTtl: remaining });
		}
		return error("Wrong code", 400);
	}

	await env.SYNC.delete(key);
	return Response.json({ code: await syncCodeForEmail(env, email) }, { headers });
}

/** Routes the email sign-in endpoints; only POST is allowed on them. */
export async function handleSyncOtp(request: Request, env: Env): Promise<Response> {
	const { pathname } = new URL(request.url);
	const route = pathname === "/api/sync/otp/request" ? handleOtpRequest : pathname === "/api/sync/otp/verify" ? handleOtpVerify : null;
	if (!route) return error("Not found", 404);
	if (request.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: { ...headers, allow: "POST" } });
	if (!(await passesLimiter(request, env))) return error("Too many requests", 429);
	return route(request, env);
}
