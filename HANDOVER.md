# Handover: quran-words

Live at https://quran-words.firofame.workers.dev

Why things are the way they are. "Decided" = the user chose or agreed. "Recommended" = the assistant's call, not objected to yet.

**Goal:** understand the Quran, by learning Quranic Arabic with as little effort as possible. One user, syncs by email. This is the user's main Quran project (decided 2026-12-18): quran-reader, the old reading app, was deleted that day because the user saw vocabulary as the better long-term path to understanding. Likely next step once the deck is steady: basic grammar (verb patterns, pronoun endings), since words alone don't give full understanding.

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
| Spaced repetition, 5 new words a day, 500 words, pick-from-four for new/forgotten words, first correct answer back next day | Carried over unchanged from quran-reader (now deleted). Intervals 1, 3, 7, 16, 35, 90, 180 days: recall after a gap is the best-supported way to learn; five a day keeps it short. 500 most frequent words make up about 56% of the Quran's words, about 100 days at 5 a day. New and forgotten words are picked from 4 meanings because a new word gives nothing to recall yet; after that, recalling teaches more than recognising. First correct answer returns next day, not after 3, since picking from four can be luck. Rejected: pausing new words while older ones are shaky, as no known study supports it and the user wants evidence-based techniques only. Review is its own screen: quizzing inside a verse interrupts reading and the translation gives the answer away |
| Sync card hidden behind a sync icon in the "Words" heading row (decided 2026-12-18) | The user asked; set up once, so it shouldn't take space every day. Rejected: the icon alone under the review card, which looked like it floated in the air. Opened state isn't remembered |
| Theme follows the system (recommended) | No settings page needed |

**Traps**
- `review.ts` and `sync.ts` are imported by the Worker: keep explicit `.ts` imports.
- Deleting `sync-server-key` from KV changes every email's sync code: all devices lose their link to their cards.
- Sign-in mail uses Resend's test sender, which normally reaches only the Resend account owner.
- `src/index.css` was copied from quran-reader's stylesheet (now deleted); reader-only rules are still in it.
- Auto-play: a card plays its ayah by itself once loaded. When the browser blocks that (no tap yet, e.g. the app opened straight to a card), no error is shown; the play button works. Before 2026-12-18 this showed "The recitation could not be opened".

**Not tested:** a real sign-in email, iPhone/Safari.
