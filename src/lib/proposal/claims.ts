/**
 * Finds figures, dates and promises in proposal text that nobody gave us.
 * This is plain code, not Claude checking itself. It cannot tell whether a
 * sentence is true, only whether its numbers and claims appear in the inputs.
 */
export type Warning = { text: string; reason: string }

const WORDS: Record<string, number> = {
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, ninety: 90,
}
const SCALE: Record<string, number> = {
  k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9,
}
const NUMBER = /(?<![\w.])(?:[₦$€£₵]\s?)?(\d[\d,]*(?:\.\d+)?)(?:\s?(thousand|million|billion|mn|bn|k|m|b)\b)?(\s?%|\s?percent)?/gi
const WORD = new RegExp(`\\b(${Object.keys(WORDS).join("|")})\\b`, "gi")
const MONTH = /\b(January|February|March|April|June|July|August|September|October|November|December)\b/g
const PROMISES: [RegExp, string][] = [
  [/\bguarant(?:ee|ees|eed)\b/gi, "a guarantee"],
  [/\bdiscount(?:s|ed)?\b/gi, "a discount"],
  [/\brefund(?:s|ed|able)?\b/gi, "a refund"],
  [/\bfree of charge\b|\bat no (?:extra |additional )?cost\b/gi, "something free"],
  [/\bcase stud(?:y|ies)\b/gi, "a case study"],
  [/\baward[- ]winning\b/gi, "an award"],
  [/\bcertified\b/gi, "a certification"],
  [/\bour (?:other |previous |past |existing )?clients\b|\bpast clients\b|\bprevious clients\b/gi, "other clients"],
  [/\b(?:double|triple|halve)[sd]?\b/gi, "a result"],
]

const value = (digits: string, scale?: string) =>
  Number(digits.replace(/,/g, "")) * (scale ? SCALE[scale.toLowerCase()] : 1)

function numbersIn(text: string): Set<number> {
  const found = new Set<number>()
  for (const m of text.matchAll(NUMBER)) {
    found.add(value(m[1]))
    found.add(value(m[1], m[2]))
  }
  for (const m of text.matchAll(WORD)) found.add(WORDS[m[1].toLowerCase()])
  return found
}

/** `sources` is everything we were given: the form, the material and any instructions. */
export function findUnsupported(text: string, sources: string[]): Warning[] {
  const given = sources.join("\n")
  const known = numbersIn(given)
  const lower = given.toLowerCase()
  const warnings = new Map<string, string>()
  // List numbering at the start of a line is layout, not a claim.
  const body = text.replace(/^\s*\d+[.)]\s+/gm, "")

  for (const m of body.matchAll(NUMBER)) {
    if (!known.has(value(m[1], m[2]))) {
      const near = m[3] ? "This percentage is not in the inputs." : "This number is not in the inputs."
      warnings.set(m[0].trim(), near)
    }
  }
  for (const m of body.matchAll(WORD)) {
    if (!known.has(WORDS[m[1].toLowerCase()])) {
      const phrase = /^\w+(?:[ -]\w+)?/.exec(body.slice(m.index))?.[0] ?? m[1]
      warnings.set(phrase, "This number is not in the inputs.")
    }
  }
  for (const m of body.matchAll(MONTH)) {
    if (!lower.includes(m[1].toLowerCase()) && !lower.includes(m[1].slice(0, 3).toLowerCase() + " ")) {
      warnings.set(m[1], "This date is not in the inputs.")
    }
  }
  for (const [pattern, what] of PROMISES) {
    for (const m of body.matchAll(pattern)) {
      if (!lower.includes(m[0].toLowerCase())) warnings.set(m[0], `This mentions ${what} that is not in the inputs.`)
    }
  }
  return [...warnings].map(([t, reason]) => ({ text: t, reason }))
}
