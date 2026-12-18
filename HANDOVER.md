# Handover: quran-words

Live at https://quran-words.firofame.workers.dev

Why things are the way they are. "Decided" = the user chose or agreed. "Recommended" = the assistant's call, not objected to yet.

**Goal:** learn Quranic Arabic with as little effort as possible. One user, syncs by email.

| Decision | Why |
|---|---|
| Learning split out of quran-reader into its own app (decided 2026-12-18) | The user asked; the reader stays a quiet reading and prayer app, learning gets its own place. This reverses the earlier "build on the reader" choice |
| Copied code, no shared package (recommended) | Two small apps, one user: a shared package means versioning and two builds for little gain. Copied: review, choices, frequent words, word-by-word, Mushaf fonts, word grid |
| Sign-in through the reader's Worker by service binding (recommended) | One email = one sync code in both apps, no second Resend key or second sign-in code. Rejected: a copy of the sign-in (needs the mail key twice, and the HMAC key must match anyway) |
| Same KV namespace as the reader, cards under `words:<hash>` (recommended) | Gives the reading position for "new words from the ayahs just read" without a new API on the reader, and let the first sync take the cards the reader held. Rejected: asking the reader over HTTP (more code, a second request) |
| Only `PUT /api/words/<code>` (recommended) | Each request sends this device's cards and gets back the merge, so a missing key is never read before its first write (KV caches misses for a minute: the reader's #105) |
| The review after a ruku is gone (recommended) | The apps are separate pages now. The reader's daily panel links here instead |
| Spaced repetition, 5 new words a day, 500 words, pick-from-four for new/forgotten words, first correct answer back next day | Carried over unchanged from the reader; reasons in quran-reader's HANDOVER |
| Theme follows the system (recommended) | No settings page needed |

**Traps**
- `review.ts` and `sync.ts` are imported by the Worker: keep explicit `.ts` imports.
- The KV namespace and `sync-server-key` in it belong to the reader. Never delete or rewrite `sync:` keys from here.
- `src/index.css` is the reader's stylesheet; reader-only rules are still in it.

**Not tested:** real sign-in through the service binding, iPhone/Safari.
