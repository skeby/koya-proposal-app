/** One place where the material says something: the words, and which piece of material they are in. */
export type Source = { id: string; name: string }
type Text = Source & { content: string }

const safe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/**
 * Finds a quote in a text, also if the lines break in another place or the quote marks are of another kind. The AI does not always
 * quote word for word, so if the whole quote is not there, its amounts and dates are looked for: "₦1,100,000".
 */
export function quoteIn(quote: string, text: string): RegExp | null {
  const words = quote.trim().split(/\s+/).filter(Boolean).map((w) => safe(w).replace(/["“”'‘’]/g, "[\"“”'‘’]?"))
  if (!words.length) return null
  const whole = new RegExp(words.join("\\s+"), "i")
  if (whole.test(text)) return whole
  // Whole numbers only, so 15 is not found in 2015.
  const figures = (quote.match(/\d[\d,.]*\d/g) ?? []).map((f) => `(?:[₦$€£]\\s?)?(?<![\\d.,])${safe(f)}(?!\\d)`)
  return figures.length && figures.every((f) => new RegExp(f).test(text)) ? new RegExp(figures.join("|")) : null
}

/** Which piece of material a quote is from, so that a person can go and read it. Null if that is not clear. */
export function sourceOf(quote: string, materials: Text[]): Source | null {
  const found = materials.filter((m) => quoteIn(quote, m.content))
  return found.length === 1 || (found.length && quoteIn(quote, found[0].content)!.flags === "i") ? { id: found[0].id, name: found[0].name } : null
}

/** A text in pieces, with the quotes that are in it marked. */
export function marked(text: string, quotes: string[]): { text: string; mark: boolean }[] {
  const spots = quotes.flatMap((q) => {
    const at = quoteIn(q, text), hit = at?.exec(text)
    return hit ? [[hit.index, hit.index + hit[0].length] as const] : []
  }).sort((a, b) => a[0] - b[0])
  const pieces: { text: string; mark: boolean }[] = []
  let done = 0
  for (const [from, to] of spots) {
    if (from < done) continue
    if (from > done) pieces.push({ text: text.slice(done, from), mark: false })
    pieces.push({ text: text.slice(from, to), mark: true })
    done = to
  }
  return done < text.length ? [...pieces, { text: text.slice(done), mark: false }] : pieces
}
