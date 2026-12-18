import { describe, expect, it } from "vitest";
import { SELF } from "cloudflare:test";

describe("routing", () => {
	it("answers the health check", async () => {
		const response = await SELF.fetch("https://words.example.com/health");
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ status: "ok", service: "quran-words" });
	});

	it("returns a JSON error for unknown paths", async () => {
		const response = await SELF.fetch("https://words.example.com/unknown");
		expect(response.status).toBe(404);
		expect(((await response.json()) as { error: string }).error).toBe("Not found");
	});
});
