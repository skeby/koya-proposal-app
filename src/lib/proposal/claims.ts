/**
 * Finds figures, dates and common promises in proposal text that nobody gave us.
 * This is plain code, not Claude checking itself. It compares numbers together with
 * their unit or currency, and looks for typical sales claims. It cannot tell whether
 * a sentence is true, so a person still has to read the text.
 */
export type Warning = { text: string; reason: string }

const WORDS: Record<string, number> = {
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, ninety: 90,
}
const SCALE: Record<string, number> = {
  k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9,
}
const CURRENCY: Record<string, string> = {
  "₦": "NGN", ngn: "NGN", naira: "NGN", "$": "USD", usd: "USD", dollar: "USD", dollars: "USD",
  "€": "EUR", eur: "EUR", euro: "EUR", euros: "EUR", "£": "GBP", gbp: "GBP", pound: "GBP", pounds: "GBP", "₵": "GHS", ghs: "GHS",
}
const CODES = "NGN|USD|EUR|GBP|GHS"
// Groups: currency before, digits, scale, percent, currency after.
const NUMBER = new RegExp(
  `(?<![\\p{L}\\d_.])(?<!\\p{L}-)([₦$€£₵]\\s?|(?:${CODES})\\s?)?(\\d[\\d,]*(?:\\.\\d+)?)(?:\\s?(thousand|million|billion|mn|bn|k|m|b)\\b)?(\\s?%|\\s?percent\\b|\\s?per cent\\b)?(?:\\s?(${CODES}|naira|dollars?|euros?|pounds?)\\b)?`, "giu"
)
const WORD = new RegExp(`\\b(${Object.keys(WORDS).join("|")})\\b`, "gi")
/** The unit after a number, also across a range such as "4 to 6 weeks". */
const UNIT = /^(?:\s?(?:-|–|to|or)\s?(?:\d+|[a-z]+))?[\s-]?(?:(?:working|business|calendar)\s)?(day|week|month|year|hour|minute)s?\b/i
const MONTH = /\b(January|February|March|April|June|July|August|September|October|November|December)\b/g
/** "May" is also a verb, so it only counts next to a date word or a number. */
const MAY = /\b(?:in|by|on|from|until|since|before|after|early|mid|late|\d{1,2}(?:st|nd|rd|th)?)[\s-]May\b|\bMay \d{1,4}\b/gi

const PROMISES: [RegExp, string][] = [
  [/\bguarant(?:ee|ees|eed)\b/gi, "a guarantee"],
  [/\bwarrant(?:y|ies)\b/gi, "a warranty"],
  [/\bdiscount(?:s|ed)?\b/gi, "a discount"],
  [/\brefund(?:s|ed|able)?\b|\bmoney[- ]back\b|\brisk[- ]free\b/gi, "a refund"],
  [/\bfree of charge\b|\bat no (?:extra |additional )?(?:cost|charge)\b|\bcomplimentary\b/gi, "something free"],
  [/\bcase stud(?:y|ies)\b/gi, "a case study"],
  [/\baward[- ]winning\b/gi, "an award"],
  [/\bcertified\b/gi, "a certification"],
  [/\b(?:proven )?track record\b|\bproven\b|\byears of experience\b|\bindustry[- ]leading\b/gi, "a claim about our past work"],
  [/\bour (?:other |previous |past |existing )?clients\b|\b(?:past|previous|other) (?:clients|customers)\b/gi, "other clients"],
  [/\b(?:clinics|companies|businesses|teams|firms|groups|clients|customers|organi[sz]ations) (?:just )?like yours\b|\bsimilar (?:clinics|companies|businesses|teams|firms|clients|customers|organi[sz]ations)\b/gi, "other clients"],
  [/\b(?:dozens|hundreds|thousands|scores) of\b/gi, "a number"],
  [/\b(?:double|triple|halve)[sd]?\b|\b(?:in|by) half\b|\bhalf (?:the|as many|of)\b/gi, "a result"],
  [/\b24\s?\/\s?7\b|\bround[- ]the[- ]clock\b/gi, "round-the-clock service"],
  [/\d+(?:\.\d+)?\s?(?:%|percent|per cent) (?:fewer|less|more|faster|lower|higher|drop|cut|reduction|increase|improvement|growth)\b/gi, "a result"],
]

type Figure = { text: string; value: number; kind: string | null }

/** Every number with what it counts: a currency, a percentage, a length of time, or nothing in particular. */
function figuresIn(text: string): Figure[] {
  const found: Figure[] = []
  const unitAfter = (end: number) => UNIT.exec(text.slice(end, end + 40))
  for (const m of text.matchAll(NUMBER)) {
    const value = Number(m[2].replace(/,/g, "")) * (m[3] ? SCALE[m[3].toLowerCase()] : 1)
    const money = CURRENCY[(m[1] ?? m[5] ?? "").trim().toLowerCase()]
    const unit = money || m[4] ? null : unitAfter(m.index + m[0].length)
    found.push({ text: (m[0] + (unit?.[0] ?? "")).trim(), value, kind: money ?? (m[4] ? "%" : unit?.[1].toLowerCase() ?? null) })
  }
  for (const m of text.matchAll(WORD)) {
    const unit = unitAfter(m.index + m[0].length)
    const next = unit?.[0] ?? /^[ -]\w+/.exec(text.slice(m.index + m[0].length))?.[0] ?? ""
    found.push({ text: m[0] + next, value: WORDS[m[1].toLowerCase()], kind: unit?.[1].toLowerCase() ?? null })
  }
  return found
}

const REASON = (kind: string | null) =>
  kind === null ? "This number is not in the inputs." : kind === "%" ? "This percentage is not in the inputs."
    : /^[A-Z]{3}$/.test(kind) ? "This amount is not in the inputs." : "This length of time is not in the inputs."

/** `sources` is everything we were given: the form, the material and any instructions. */
export function findUnsupported(text: string, sources: string[]): Warning[] {
  const given = sources.join("\n")
  const lower = given.toLowerCase()
  const known = figuresIn(given)
  const warnings = new Map<string, string>()
  // List numbering at the start of a line is layout, not a claim. "24/7" has its own rule below.
  const body = text.replace(/^\s*\d+[.)]\s+/gm, "")

  for (const f of figuresIn(body.replace(/\b24\s?\/\s?7\b/g, " "))) {
    const same = known.filter((k) => k.value === f.value)
    if (!same.length || (f.kind && !same.some((k) => k.kind === f.kind))) warnings.set(f.text, REASON(f.kind))
  }
  for (const m of body.matchAll(MONTH)) {
    if (!lower.includes(m[1].toLowerCase()) && !new RegExp(`\\b${m[1].slice(0, 3)}\\b`, "i").test(given)) {
      warnings.set(m[1], "This date is not in the inputs.")
    }
  }
  for (const m of body.matchAll(MAY)) if (m[0].includes("May") && !/\bMay\b/.test(given)) warnings.set(m[0], "This date is not in the inputs.")
  for (const [pattern, what] of PROMISES) {
    for (const m of body.matchAll(pattern)) {
      if (!lower.includes(m[0].toLowerCase())) warnings.set(m[0], `This mentions ${what} that is not in the inputs.`)
    }
  }
  return [...warnings].map(([t, reason]) => ({ text: t, reason }))
}
