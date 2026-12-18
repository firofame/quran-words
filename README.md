# Quran Words

Learn the Quran's 500 most frequent Arabic words, five new ones a day, each
inside an ayah, with its recitation.

- A new or forgotten word: pick its meaning from four. After that, recall it
  yourself, then check.
- Words return after 1, 3, 7, 16, 35, 90 and 180 days.
- New words come most frequent first.
- Where it can, a word is shown in ayahs often recited in salah and as duas
  (al-Fatiha, Ayat al-Kursi, Ya-Sin, the Quran's duas, the short surahs), so only its
  meaning is new.
- A word is learned in one short ayah, then each review shows it in a different
  one (up to five), so the word is recalled, not the ayah.
- Sign in with an email code to sync between devices; works without it,
  saved in the browser. Installable PWA.

Live at https://quran-words.firofame.workers.dev

## Sync

Email sign-in sends a 6-digit code through Resend (`RESEND_API_KEY` secret)
and returns a sync code: an HMAC of the email with a random key kept in KV.
Cards are stored in this app's own `SYNC` KV namespace under `words:<hash>`.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the Worker and the app locally. |
| `npm test` | Vitest: Worker tests in the Workers runtime, the rest in Node. |
| `npm run check` | Type-checks, then runs the tests. |
| `npm run deploy` | Builds and publishes the Worker and its assets. |
