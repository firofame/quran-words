/**
 * Quran Words — Cloudflare Worker.
 *
 * The app is built by Vite and served as Workers Static Assets. This script
 * answers the health check, email sign-in and the word sync.
 */

import { handleSyncOtp } from "./sync-otp.ts";
import { handleWords } from "./words.ts";

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const { pathname } = new URL(request.url);
		if (pathname === "/health") return Response.json({ status: "ok", service: "quran-words" });
		if (pathname.startsWith("/api/words/")) return handleWords(request, env);
		if (pathname.startsWith("/api/sync/otp/")) return handleSyncOtp(request, env);
		return Response.json({ error: "Not found" }, { status: 404 });
	},
} satisfies ExportedHandler<Env>;
