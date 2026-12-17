/**
 * Compatibility aliases for the original Astro entry point. The implementation is framework-neutral and lives in
 * `@santi020k/og/content`. These aliases are deprecated and will be removed in 3.0. The Astro integration is
 * `@santi020k/og/astro/integration`.
 */
import {
  collectContentCards,
  type ContentCardOptions,
  type ContentEntry,
  readContent
} from './content.js'
import type { PresetCardData } from './presets.js'

/** @deprecated Use `ContentCardOptions` from `@santi020k/og/content`. Removed in 3.0. */
export type AstroContentCardOptions<T extends PresetCardData = PresetCardData> = ContentCardOptions<T>

/** @deprecated Use `ContentEntry` from `@santi020k/og/content`. Removed in 3.0. */
export type AstroContentEntry = ContentEntry

/** @deprecated Use `collectContentCards` from `@santi020k/og/content`. Removed in 3.0. */
export const collectAstroContentCards = collectContentCards

/** @deprecated Use `readContent` from `@santi020k/og/content`. Removed in 3.0. */
export const readAstroContent = readContent
