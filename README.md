# Quran Words

Learn the Quran's 500 most frequent Arabic words, five new ones a day, each
inside an ayah, with its recitation.

- A new or forgotten word: pick its meaning from four. After that, recall it
  yourself, then check.
- Words return after 1, 3, 7, 16, 35, 90 and 180 days.
- New words come first from the ayahs you just read in the
  [Quran reader](https://quran.firofame.workers.dev), then by frequency.
- Sign in with the reader's email to sync between devices; works without it,
  saved in the browser. Installable PWA.

Live at https://quran-words.firofame.workers.dev

## How it fits with the reader

- Email sign-in is the reader's: `/api/sync/otp/*` is passed to the `quran`
  Worker through a service binding, so the same email gives the same sync code.
- Cards are stored in the reader's `SYNC` KV namespace under `words:<hash>`,
  next to the reader's `sync:<hash>`. That progress is only read, for the
  reading position (and, once, for cards stored before the split).

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the Worker and the app locally. Sign-in needs the deployed reader. |
| `npm test` | Vitest: Worker tests in the Workers runtime, the rest in Node. |
| `npm run check` | Type-checks, then runs the tests. |
| `npm run deploy` | Builds and publishes the Worker and its assets. |
