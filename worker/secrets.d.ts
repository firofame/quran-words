// Secrets are not in wrangler.jsonc, so `npm run cf-typegen` cannot generate
// them; this merges them into the generated Env.
interface Env {
	/** Sends email sign-in codes through Resend; absent means email sign-in is not set up. */
	RESEND_API_KEY?: string;
}
