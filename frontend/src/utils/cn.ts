import { twMerge } from 'tailwind-merge'

/**
 * Join class names, skipping falsy values. When two classes set the same
 * property ("bg-white bg-brand-700"), the LAST one wins. Without this, the
 * order in the generated CSS decides, and a className passed to a component
 * may be silently ignored (this once made white text appear on a white card).
 */
export function cn(...classes: Array<string | false | null | undefined>): string {
  return twMerge(classes)
}
