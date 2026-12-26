/** Shorter lists are read faster than searched. */
export const LONG_LIST = 8

const plain = (text: string) => text.normalize('NFKC').toLocaleLowerCase()

/** Every word that was typed must appear somewhere: "rao 402", "98765 43210". Nothing typed matches everything. */
export function matches(search: string, texts: (string | null | undefined)[]) {
  const all = plain(texts.filter(Boolean).join(' '))
  return plain(search)
    .split(/\s+/)
    .every((word) => all.includes(word))
}
