/** Personal mode: the app runs entirely in the page for a single organizer (no server). */
export const LOCAL = import.meta.env.MODE === 'personal';

/**
 * Practice build: a separate copy of the app that holds demo data only. It uses its own storage key,
 * never signs in to an account, and is the only build that can generate demo data.
 * The production build contains no demo generator at all.
 */
export const PRACTICE = import.meta.env.VITE_PRACTICE === '1';

/** Every storage key of the practice build is prefixed, so it can never read or write the real league. */
export const STORAGE_PREFIX = PRACTICE ? 'mmc-practice' : 'mmc-league';

/** True in the GitHub Pages build, where the practice app is published next to the live app at ./practice/. */
export const HAS_PRACTICE = import.meta.env.VITE_HAS_PRACTICE === '1';
