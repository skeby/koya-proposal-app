import { figuresIn } from "@/lib/proposal/claims"

/**
 * Claude only points at words in the notes. This code finds those words and copies the
 * notes themselves, so a name, price or timeline can never be Claude's own.
 */

/** Evens out capitals, spaces, quotes and dashes, and remembers where each kept character came from. */
function fold(source: string) {
  let out = ""
  const at: number[] = []
  for (let i = 0; i < source.length; i++) {
    let c = source[i]
    if (/[\u200b-\u200d\u2060\ufeff\u00ad]/.test(c)) continue
    if (/\s/.test(c)) {
      if (!out || out.endsWith(" ")) continue
      c = " "
    } else if (/[‘’ʼ]/.test(c)) c = "'"
    else if (/[“”]/.test(c)) c = '"'
    else if (/[‐‑‒–—−]/.test(c)) c = "-"
    for (const letter of c.toLowerCase()) { out += letter; at.push(i) }
  }
  return { out, at }
}

const SCALE_AFTER = /^(?:[.,]\d|\s?%|\s?(?:k|m|mn|bn|thousand|million|billion|percent|naira|dollars?|pounds?|euros?)\b)/
const MONEY_BEFORE = /(?:\d[.,]|[₦$€£₵#]\s?|\b(?:n|ngn|usd|gbp|eur)\s)$/

/** `line` is shown, cut to the words around the match if it is long. `at` is where that line starts, so two finds in one line are shown once. */
export type Found = { text: string; line: string; at: number; sentence: string }

/** The piece of the notes that Claude quoted, with the line and sentence it stands in. Null if it is not there as whole words and whole amounts. */
export function findInNotes(quote: string, notes: string): Found | null {
  const source = notes.normalize("NFC")
  const n = fold(source)
  const q = fold(quote.normalize("NFC")).out.trim().replace(/^["']+|["'.,;:]+$/g, "")
  if (!q) return null
  for (let i = n.out.indexOf(q); i >= 0; i = n.out.indexOf(q, i + 1)) {
    const before = n.out.slice(0, i), after = n.out.slice(i + q.length)
    // Whole words: not "ada@example.co" out of "ada@example.com", nor "5 weeks" out of "15 weeks".
    if (/[\p{L}\p{N}]$/u.test(before) && /^[\p{L}\p{N}]/u.test(q)) continue
    if (/^[\p{L}\p{N}]/u.test(after) && /[\p{L}\p{N}]$/u.test(q)) continue
    // Whole amounts: not "400,000" out of "₦2,400,000", nor "2.4" out of "2.4 million".
    if (/^\d/.test(q) && MONEY_BEFORE.test(before)) continue
    if (/\d$/.test(q) && SCALE_AFTER.test(after)) continue
    const start = n.at[i], end = n.at[i + q.length - 1] + 1
    const from = source.lastIndexOf("\n", start) + 1
    const to = source.indexOf("\n", end)
    const line = source.slice(from, to < 0 ? undefined : to).replace(/\s+/g, " ").trim()
    const text = source.slice(start, end).replace(/\s+/g, " ")
    const sentence = sentenceStart(source.slice(from, start)) + text + sentenceEnd(source.slice(end, to < 0 ? undefined : to))
    return { text, at: from, line: line.length > 200 ? around(line, source.slice(start, end)) : line, sentence: sentence.replace(/\s+/g, " ").trim() }
  }
  return null
}

const sentenceStart = (before: string) => before.split(/(?<=[.!?])\s/).at(-1)!
/** Up to the end of the sentence, and into the next one if that sets a condition: "5 weeks. Only if they send the files." */
function sentenceEnd(after: string) {
  const [rest, next = ""] = after.split(/(?<=[.!?])\s+/)
  return /^(?:plus|but|if|only|unless|subject|depend|exclu|not |\+)/i.test(next) ? `${rest} ${next}` : rest
}

/** Words that say nothing about the terms, such as "Price:" or "we agreed". */
const PLAIN = /\b(?:timeline|duration|price|pricing|cost|budget|fee|total|we|they|she|he|said|say|agree|agreed|is|it|the|a|and|for|at|of)\b/gi

/** The price from its first word that matters: "We agree ₦700k" is "₦700k". */
export function fromAmount(price: string): string {
  const at = /[\p{L}\p{N}₦$€£₵#]/u.exec(price.replace(PLAIN, (w) => " ".repeat(w.length)))?.index ?? 0
  return price.slice(at)
}

/** True if the sentence says more than the pieces copied out of it, such as "₦3m before VAT" when only "₦3m" was copied. */
export function leavesOut(found: Found, copied: string[]): boolean {
  const rest = [...copied].sort((a, b) => b.length - a.length).reduce((s, c) => s.replace(c, " "), found.sentence)
  return /[\p{L}\p{N}]/u.test(rest.replace(PLAIN, " "))
}

/** A long line, such as a whole paragraph, is cut down to the words around the match. */
function around(line: string, match: string) {
  const at = Math.max(0, line.indexOf(match.replace(/\s+/g, " ")))
  const from = Math.max(0, at - 60), to = Math.min(line.length, at + match.length + 80)
  return `${from ? "…" : ""}${line.slice(from, to).trim()}${to < line.length ? "…" : ""}`
}

const EMAIL = /[\p{L}\p{N}._%+'-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu
const SHARED = /^(?:gmail|googlemail|yahoo|ymail|outlook|hotmail|live|icloud|me|proton|protonmail|aol)\./

/** Every client address in the notes. Our own addresses, and anyone else's at our own domain, are left out. */
export function clientEmails(notes: string, ours: string[]): string[] {
  const mine = ours.map((e) => (/<([^>]+)>/.exec(e)?.[1] ?? e).trim().toLowerCase()).filter((e) => e.includes("@"))
  const domains = new Set(mine.map((e) => e.split("@")[1]).filter((d) => !SHARED.test(d)))
  const found = (notes.match(EMAIL) ?? []).map((e) => e.replace(/^['.]+|[.'-]+$/g, "").toLowerCase())
  return [...new Set(found)].filter((e) => !mine.includes(e) && !domains.has(e.split("@")[1]))
}

/** Something that reads like an address but is not a whole one: "ada at example dot com", "ada@example". */
export function almostEmail(notes: string): string | null {
  return /\b[\w.+-]+\s?(?:\(at\)|\[at\]|\bat\b)\s?[\w-]+(?:\s?(?:\(dot\)|\[dot\]|\bdot\b)\s?[a-z]{2,})+/i.exec(notes)?.[0]
    ?? /(?:^|\s)([\w.+-]+@[\w-]*)(?![\w.-]*\.\w)/.exec(notes)?.[1] ?? null
}

export type Amount = { text: string; value: number; currency: string | null }

/** The different amounts of money in the notes. Large bare numbers count too, but not phone numbers. */
export function amountsIn(notes: string): Amount[] {
  const seen = new Map<number, Amount>()
  for (const f of figuresIn(notes)) {
    const bare = /^\d+$/.test(f.text)
    if (!f.money && (f.kind !== null || f.value < 10_000 || (bare && (f.text.startsWith("0") || f.text.length >= 9)))) continue
    if (!seen.has(f.value)) seen.set(f.value, { text: f.text, value: f.value, currency: f.money ? f.kind : null })
  }
  return [...seen.values()]
}

/** "ifeoma okafor" becomes "Ifeoma Okafor". Anything typed with a capital is left alone. */
export const nameCase = (s: string) =>
  s === s.toLowerCase() ? s.replace(/(^|[\s'-])(\p{L})/gu, (_, gap, letter) => gap + letter.toUpperCase()) : s
