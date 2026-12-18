import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SELF } from "cloudflare:test";
import { handleSyncOtp } from "../../worker/sync-otp";
import { SYNC_CODE_PATTERN } from "../../src/lib/sync";

// The worker's Env comes from worker-configuration.d.ts, which this test
// project does not include; declare the parts the handler under test uses.
declare global {
	interface Env {
		SYNC: {
			get(key: string, type: "json"): Promise<unknown>;
			get(key: string): Promise<string | null>;
			put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
			delete(key: string): Promise<void>;
		};
		SYNC_LIMITER: { limit(input: { key: string }): Promise<{ success: boolean }> };
		RESEND_API_KEY?: string;
	}
}

interface Stored {
	value: string;
	expirationTtl?: number;
}

class FakeKv {
	store = new Map<string, Stored>();

	async get(key: string, type?: string): Promise<unknown> {
		const entry = this.store.get(key);
		if (!entry) return null;
		return type === "json" ? JSON.parse(entry.value) as unknown : entry.value;
	}

	async put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void> {
		this.store.set(key, { value, expirationTtl: options?.expirationTtl });
	}

	async delete(key: string): Promise<void> {
		this.store.delete(key);
	}
}

async function sha256Hex(text: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
	return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

const otpRecordKey = async (email: string): Promise<string> => `otp:${await sha256Hex(email)}`;

let kv: FakeKv;
let env: Env;
let resendStatus: number;
let fetchMock: ReturnType<typeof vi.fn>;

function makeEnv(apiKey?: string): Env {
	kv = new FakeKv();
	return {
		SYNC: kv,
		SYNC_LIMITER: { limit: async () => ({ success: true }) },
		...(apiKey ? { RESEND_API_KEY: apiKey } : {}),
	} as unknown as Env;
}

const request = (path: string, body: unknown, method = "POST") => handleSyncOtp(new Request(`https://words.example.com${path}`, {
	method,
	headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.9" },
	body: method === "POST" ? JSON.stringify(body) : undefined,
}), env);

const wrongCode = (code: string): string => (code.startsWith("0") ? "999999" : "000000");

async function sentOtp(): Promise<string> {
	const call = fetchMock.mock.calls.at(-1);
	const body = JSON.parse(call![1].body as string) as { text: string };
	return /code is (\d{6})/.exec(body.text)![1];
}

async function requestCode(email: string): Promise<string> {
	const response = await request("/api/sync/otp/request", { email });
	expect(response.status).toBe(200);
	await response.arrayBuffer();
	return sentOtp();
}

beforeEach(() => {
	resendStatus = 200;
	env = makeEnv("test-resend-key");
	fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: "sent" }), { status: resendStatus }));
	vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("email sign-in codes", () => {
	it("stores only the code's hash and emails it through Resend", async () => {
		const response = await request("/api/sync/otp/request", { email: "  Reader@Example.COM " });
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ ok: true });

		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(url).toBe("https://api.resend.com/emails");
		expect((init.headers as Record<string, string>).authorization).toBe("Bearer test-resend-key");
		const body = JSON.parse(init.body as string) as { from: string; to: string[]; subject: string; text: string };
		expect(body.from).toBe("Quran Words <onboarding@resend.dev>");
		expect(body.to).toEqual(["reader@example.com"]);
		expect(body.subject).toBe("Your Quran Words sign-in code");
		const otp = /code is (\d{6})/.exec(body.text)![1];
		expect(body.text).toBe(`Your sign-in code is ${otp}. It expires in 10 minutes. If you didn't request this, ignore this email.`);

		const key = await otpRecordKey("reader@example.com");
		const stored = kv.store.get(key);
		expect(stored?.expirationTtl).toBe(600);
		const record = JSON.parse(stored!.value) as { hash: string; createdAt: number; attempts: number };
		expect(record.hash).toBe(await sha256Hex(`reader@example.com:${otp}`));
		expect(record.hash).toMatch(/^[0-9a-f]{64}$/);
		expect(record.attempts).toBe(0);
		expect(Math.abs(Date.now() - record.createdAt)).toBeLessThan(10_000);
		expect(stored!.value).not.toContain(`"${otp}"`);
	});

	it("answers 503 without a Resend key and sends nothing", async () => {
		env = makeEnv(undefined);
		const response = await request("/api/sync/otp/request", { email: "reader@example.com" });
		expect(response.status).toBe(503);
		expect(await response.json()).toEqual({ error: "Email login is not set up yet" });
		expect(fetchMock).not.toHaveBeenCalled();
		expect(kv.store.size).toBe(0);
	});

	it("refuses a second code inside the cooldown", async () => {
		await requestCode("reader@example.com");
		const response = await request("/api/sync/otp/request", { email: "reader@example.com" });
		expect(response.status).toBe(429);
		await response.arrayBuffer();
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it("rejects a malformed email without sending", async () => {
		const response = await request("/api/sync/otp/request", { email: "not-an-email" });
		expect(response.status).toBe(400);
		await response.arrayBuffer();
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("deletes the record and answers 502 when Resend fails", async () => {
		resendStatus = 500;
		const response = await request("/api/sync/otp/request", { email: "reader@example.com" });
		expect(response.status).toBe(502);
		expect(await response.json()).toEqual({ error: "Couldn't send the code. Try again later." });
		expect(kv.store.has(await otpRecordKey("reader@example.com"))).toBe(false);
	});

	it("counts a wrong code and rewrites the record with its remaining life", async () => {
		const otp = await requestCode("reader@example.com");
		const key = await otpRecordKey("reader@example.com");
		const response = await request("/api/sync/otp/verify", { email: "reader@example.com", code: wrongCode(otp) });
		expect(response.status).toBe(400);
		expect(await response.json()).toEqual({ error: "Wrong code" });
		const record = JSON.parse(kv.store.get(key)!.value) as { attempts: number };
		expect(record.attempts).toBe(1);
		expect(kv.store.get(key)?.expirationTtl).toBeLessThanOrEqual(600);
		expect(kv.store.get(key)?.expirationTtl).toBeGreaterThan(0);
	});

	it("burns the record after five wrong codes", async () => {
		const otp = await requestCode("reader@example.com");
		const key = await otpRecordKey("reader@example.com");
		for (let attempt = 0; attempt < 5; attempt++) {
			const response = await request("/api/sync/otp/verify", { email: "reader@example.com", code: wrongCode(otp) });
			expect(response.status).toBe(400);
			await response.arrayBuffer();
		}
		expect(kv.store.has(key)).toBe(false);
		const response = await request("/api/sync/otp/verify", { email: "reader@example.com", code: otp });
		expect(response.status).toBe(400);
		expect(await response.json()).toEqual({ error: "Code expired — request a new one" });
	});

	it("treats an old record as expired", async () => {
		const email = "reader@example.com";
		const record = { hash: await sha256Hex(`${email}:111111`), createdAt: Date.now() - 601_000, attempts: 0 };
		kv.store.set(await otpRecordKey(email), { value: JSON.stringify(record) });
		const response = await request("/api/sync/otp/verify", { email, code: "111111" });
		expect(response.status).toBe(400);
		expect(await response.json()).toEqual({ error: "Code expired — request a new one" });
	});

	it("returns the same stable sync code for the same email, and a different one for another", async () => {
		const signIn = async (email: string): Promise<string> => {
			const otp = await requestCode(email);
			const response = await request("/api/sync/otp/verify", { email, code: otp });
			expect(response.status).toBe(200);
			const body = await response.json() as { code: string };
			expect(body.code).toMatch(SYNC_CODE_PATTERN);
			expect(kv.store.has(await otpRecordKey(email))).toBe(false);
			return body.code;
		};

		const first = await signIn("Reader@Example.com");
		expect(await signIn("reader@example.com")).toBe(first);
		expect(await signIn("other@example.com")).not.toBe(first);
		expect(kv.store.has("sync-server-key")).toBe(true);
		expect(kv.store.get("sync-server-key")?.value).toMatch(/^[0-9a-f]{64}$/);
	});

	it("counts a malformed code as a wrong attempt", async () => {
		await requestCode("reader@example.com");
		const key = await otpRecordKey("reader@example.com");
		for (const code of ["12a456", 123456]) {
			const response = await request("/api/sync/otp/verify", { email: "reader@example.com", code });
			expect(response.status).toBe(400);
			expect(await response.json()).toEqual({ error: "Wrong code" });
		}
		expect((JSON.parse(kv.store.get(key)!.value) as { attempts: number }).attempts).toBe(2);
	});

	it("keeps a near-expiry wrong attempt above KV's 60s minimum TTL", async () => {
		const email = "reader@example.com";
		const record = { hash: await sha256Hex(`${email}:111111`), createdAt: Date.now() - 590_000, attempts: 0 };
		const key = await otpRecordKey(email);
		kv.store.set(key, { value: JSON.stringify(record), expirationTtl: 600 });
		const response = await request("/api/sync/otp/verify", { email, code: "222222" });
		expect(response.status).toBe(400);
		expect(await response.json()).toEqual({ error: "Wrong code" });
		expect((JSON.parse(kv.store.get(key)!.value) as { attempts: number }).attempts).toBe(1);
		expect(kv.store.get(key)?.expirationTtl).toBe(60);
		const ok = await request("/api/sync/otp/verify", { email, code: "111111" });
		expect(ok.status).toBe(200);
		await ok.arrayBuffer();
		expect(kv.store.has(key)).toBe(false);
	});

	it("rate-limits both OTP endpoints", async () => {
		env.SYNC_LIMITER = { limit: async () => ({ success: false }) };
		for (const path of ["/api/sync/otp/request", "/api/sync/otp/verify"]) {
			const response = await request(path, { email: "reader@example.com", code: "123456" });
			expect(response.status).toBe(429);
			await response.arrayBuffer();
		}
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("allows only POST on the OTP routes", async () => {
		const response = await request("/api/sync/otp/request", undefined, "GET");
		expect(response.status).toBe(405);
		await response.arrayBuffer();
	});

	it("is wired into the worker", async () => {
		const response = await SELF.fetch("https://words.example.com/api/sync/otp/request", { method: "GET" });
		expect(response.status).toBe(405);
		await response.arrayBuffer();
	});
});
