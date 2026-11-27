import { defineRouting } from "next-intl/routing";

/**
 * Locale configuration. The app uses a cookie-based locale (no locale prefix
 * in the URL) because this is an operational dashboard, not a marketing site.
 * The public QR menu also reads the same cookie and falls back to the default.
 */
export const LOCALE_COOKIE_NAME = "NEXT_LOCALE";
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export const routing = defineRouting({
  locales: ["en", "fr"],
  defaultLocale: "en",
  localePrefix: "never",
  localeCookie: {
    name: LOCALE_COOKIE_NAME,
    maxAge: LOCALE_COOKIE_MAX_AGE,
  },
});

export type Locale = (typeof routing.locales)[number];
