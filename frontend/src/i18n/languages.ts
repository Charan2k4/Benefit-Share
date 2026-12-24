/**
 * Languages the interface is translated into, each written in its own script.
 *
 * To add one (for example Telugu):
 *   1. create src/i18n/te.ts and the folder src/i18n/te (copy hi.ts and hi/);
 *   2. add it to `loaders` in src/i18n/index.ts;
 *   3. add it to the list below.
 * It then appears on the first screen, in the switcher and in the profile. The
 * backend already accepts te, ta, kn, mr and bn for preferred_language.
 */
export const SUPPORTED_LANGUAGES = [
  { code: 'en', label: 'English', prompt: 'Choose your language' },
  { code: 'hi', label: 'हिन्दी', prompt: 'अपनी भाषा चुनें' },
] as const

export type LanguageCode = (typeof SUPPORTED_LANGUAGES)[number]['code']

export const languageOptions = SUPPORTED_LANGUAGES.map((l) => ({ value: l.code, label: l.label }))

export const isSupportedLanguage = (code: string | null | undefined): code is LanguageCode =>
  SUPPORTED_LANGUAGES.some((language) => language.code === code)
