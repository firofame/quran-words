# Handover: quran-words

Live at https://quran-words.firofame.workers.dev

Why things are the way they are. "Decided" = the user chose or agreed. "Recommended" = the assistant's call, not objected to yet.

**Goal:** learn Quranic Arabic with as little effort as possible. One user, syncs by email.

| Decision | Why |
|---|---|
| Learning split out of quran-reader into its own app (decided 2026-12-18) | The user asked; the reader stays a quiet reading and prayer app, learning gets its own place. This reverses the earlier "build on the reader" choice |
| Fully detached from the reader (decided 2026-12-18) | The user asked: own KV namespace, own email sign-in and key, no link either way. Briefly it shared the reader's KV and sign-in and read its position; that was undone the same day |
| Started fresh, no progress carried over (decided 2026-12-18) | The user asked. The 17 cards copied from the reader were deleted, and the browser keys moved to `:v2` so earlier local answers are ignored |
| Each review moves the word to its next ayah, up to 5 per word (decided 2026-12-18) | One fixed ayah let the ayah, not the word, cue the answer; varied contexts transfer better. First ayah = shortest with at least 4 words and the common meaning (unchanged); the others are the next shortest, at most 20 words, distinct ayahs. A word forgotten in a sitting keeps its ayah for the retry. Not done: a second card for a word's second common meaning (e.g. مَا "what"/"not") |
| Words are shown first in ayahs recited often: al-Fatiha, Ayat al-Kursi, the end of al-Baqarah, Ya-Sin (added at the user's word), the Quran's duas, surahs 103 and 105-114 (decided 2026-12-18) | The Arabic is already known, so only the meaning is new, and every salah reviews it for free. Used as contexts, not a separate dua deck: memorising duas is another goal and adds effort. List is `FAMILIAR` in the build script; 60:4 left out (long, only its end is a dua). New-word order stays by frequency |
| New words by frequency only (consequence of detaching) | "Words from the ayahs just read first" needed the reader's position |
| Copied code, no shared package (recommended) | Two small apps, one user: a shared package means versioning and two builds for little gain. Copied: review, choices, frequent words, word-by-word, Mushaf fonts, word grid |
| Only `PUT /api/words/<code>` (recommended) | Each request sends this device's cards and gets back the merge, so a missing key is never read before its first write (KV caches misses for a minute) |
| Spaced repetition, 5 new words a day, 500 words, pick-from-four for new/forgotten words, first correct answer back next day | Carried over unchanged from the reader; reasons in quran-reader's HANDOVER |
| Theme follows the system (recommended) | No settings page needed |

**Traps**
- `review.ts` and `sync.ts` are imported by the Worker: keep explicit `.ts` imports.
- Deleting `sync-server-key` from KV changes every email's sync code: all devices lose their link to their cards.
- Sign-in mail uses Resend's test sender, which normally reaches only the Resend account owner.
- `src/index.css` is the reader's stylesheet; reader-only rules are still in it.

**Not tested:** a real sign-in email, iPhone/Safari.
