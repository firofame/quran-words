/**
 * Quran Words — Cloudflare Worker.
 *
 * The app is built by Vite and served as Workers Static Assets. This script
 * answers the health check, the word sync, and passes email sign-in to the
 * reader's Worker, so one email is one account in both apps.
 */

import { handleWords } from "./words.ts";

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const { pathname } = new URL(request.url);
		if (pathname === "/health") return Response.json({ status: "ok", service: "quran-words" });
		if (pathname.startsWith("/api/words/")) return handleWords(request, env);
		// The reader's Worker holds the mail key and derives the sync code from the email.
		if (pathname.startsWith("/api/sync/otp/")) return env.READER.fetch(request);
		return Response.json({ error: "Not found" }, { status: 404 });
	},
} satisfies ExportedHandler<Env>;
