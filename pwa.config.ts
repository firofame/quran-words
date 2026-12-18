import type { RuntimeCaching } from 'workbox-build'

/**
 * What the service worker keeps beyond the precached app and translation, so
 * an ayah opened once with a connection opens again offline: its Arabic
 * words, the Mushaf page fonts that draw them, and the Amiri fallback font.
 * The recitation is streamed with range requests, which a cache cannot
 * replay, so it stays online-only.
 *
 * Patterns are plain regular expressions because Workbox copies them into the
 * generated service worker.
 */

const DAY = 24 * 60 * 60

/** Quran.com's words, word meanings and word timings for one ayah. */
export const WORDS_PATTERN = /^https:\/\/api\.quran\.com\/api\/v4\/verses\/by_key\//

/** The King Fahad Complex V2 font of one Mushaf page, from either host. */
export const MUSHAF_FONT_PATTERN = /^https:\/\/(?:quran\.com|verses\.quran\.foundation)\/fonts\/quran\//

export const GOOGLE_FONTS_CSS_PATTERN = /^https:\/\/fonts\.googleapis\.com\//
export const GOOGLE_FONTS_FILE_PATTERN = /^https:\/\/fonts\.gstatic\.com\//

/** Worker routes that must reach the network, never the app shell. */
export const NAVIGATE_FALLBACK_DENYLIST = [/^\/api\//, /^\/health$/]

export const runtimeCaching: RuntimeCaching[] = [
  {
    // Shown at once from the cache, refreshed in the background.
    urlPattern: WORDS_PATTERN,
    handler: 'StaleWhileRevalidate',
    options: {
      cacheName: 'quran-words',
      expiration: { maxEntries: 6236, maxAgeSeconds: 365 * DAY },
      cacheableResponse: { statuses: [200] },
    },
  },
  {
    // A page's font never changes, so the cached copy is used as it is.
    urlPattern: MUSHAF_FONT_PATTERN,
    handler: 'CacheFirst',
    options: {
      cacheName: 'mushaf-fonts',
      expiration: { maxEntries: 604, maxAgeSeconds: 365 * DAY },
      cacheableResponse: { statuses: [200] },
    },
  },
  {
    urlPattern: GOOGLE_FONTS_CSS_PATTERN,
    handler: 'StaleWhileRevalidate',
    options: {
      cacheName: 'google-fonts-stylesheets',
      expiration: { maxEntries: 4, maxAgeSeconds: 365 * DAY },
      cacheableResponse: { statuses: [0, 200] },
    },
  },
  {
    urlPattern: GOOGLE_FONTS_FILE_PATTERN,
    handler: 'CacheFirst',
    options: {
      cacheName: 'google-fonts-files',
      expiration: { maxEntries: 30, maxAgeSeconds: 365 * DAY },
      cacheableResponse: { statuses: [0, 200] },
    },
  },
]
