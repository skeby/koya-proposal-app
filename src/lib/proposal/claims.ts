/**
 * Finds figures, dates and common promises in proposal text that nobody gave us.
 * This is plain code, not Claude checking itself. It compares numbers together with
 * their unit or currency, and looks for typical sales claims. It cannot tell whether
 * a sentence is true, so a person still has to read the text.
 */
export type Warning = { text: string; reason: string }

const SMALL: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
}
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 }
const SCALE: Record<string, number> = {
  hundred: 100, k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9,
}
const CURRENCY: Record<string, string> = {
  "₦": "NGN", n: "NGN", "#": "NGN", ngn: "NGN", naira: "NGN", "$": "USD", usd: "USD", dollar: "USD", dollars: "USD",
  "€": "EUR", eur: "EUR", euro: "EUR", euros: "EUR", "£": "GBP", gbp: "GBP", pound: "GBP", pounds: "GBP", "₵": "GHS", "gh₵": "GHS", ghs: "GHS", cedi: "GHS", cedis: "GHS",
  "us$": "USD", kes: "KES", ksh: "KES", shilling: "KES", shillings: "KES", zar: "ZAR", rand: "ZAR", xof: "XOF", cfa: "XOF",
}
const CODES = "NGN|USD|EUR|GBP|GHS|KES|KSh|ZAR|XOF|CFA"
const AFTER = `${CODES}|naira|dollars?|euros?|pounds?|cedis?|shillings?|rand`
/** People also type naira as N750k or #500,000. A short N3 or #1 is not money. */
const TYPED_NAIRA = "[N#](?=\\d{3}|\\d{1,3},\\d|\\d+(?:\\.\\d+)?\\s?(?:thousand|million|billion|mn|bn|k|m)\\b)"
// Groups: currency before, digits, scale, percent, currency after.
const NUMBER = new RegExp(
  `(?<![\\p{L}\\d_.])(?<!\\p{L}-)((?:US(?=\\$)|GH(?=₵))?[₦$€£₵]\\s?|(?:${CODES})\\s?|${TYPED_NAIRA})?(\\d(?:[\\d,]*\\d)?(?:\\.\\d+)?)(?:\\s?(thousand|million|billion|mn|bn|k|m|b)\\b)?(\\s?%|\\s?percent\\b|\\s?per cent\\b)?(?:\\s?(${AFTER})\\b)?`, "giu"
)
// Groups: tens, units after them, any other small number, scale, currency after.
const WORD = new RegExp(
  `\\b(?:(${Object.keys(TENS).join("|")})(?:[ -](${Object.keys(SMALL).slice(0, 9).join("|")}))?|(${Object.keys(SMALL).join("|")}))\\b(?:[ -](hundred|thousand|million|billion)\\b)?(?:\\s(${AFTER})\\b)?`, "gi"
)
const UNITS: [string, string][] = [
  ["day", "days?"], ["week", "weeks?|wks?"], ["month", "months?|mths?"], ["year", "years?|yrs?"], ["hour", "hours?|hrs?"], ["minute", "minutes?|mins?"],
]
/** The unit after a number, also across a range such as "4 to 6 weeks". */
const UNIT = new RegExp(`^(?:\\s?(?:-|–|to|or)\\s?(?:\\d+|[a-z]+))?[\\s-]?(?:(?:working|business|calendar)\\s)?(${UNITS.map(([, forms]) => forms).join("|")})\\b`, "i")
const unitName = (typed: string) => UNITS.find(([, forms]) => new RegExp(`^(?:${forms})$`, "i").test(typed))![0]
const MONTH = /\b(January|February|March|April|June|July|August|September|October|November|December)\b/g
/** "May" is also a verb, so it only counts next to a date word or a number. */
const MAY = /\b(?:in|by|on|from|until|since|before|after|early|mid|late|\d{1,2}(?:st|nd|rd|th)?)[\s-]May\b|\bMay \d{1,4}\b/gi

/** A length of time or a date without a number in it. */
const SOON = /\b(?:in|within) (?:an?|the next) (?:hour|day|week|fortnight|month|year)\b|\b(?:tomorrow|overnight|next (?:week|month|year))\b/gi
/** A web address or an email address. An invented one would send the client somewhere else. */
const ADDRESS = /\b(?:https?:\/\/|www\.)[^\s)\]>"”]+|[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+|\b[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.(?:com|net|org|io|co|app|dev|ng|gh|ke|za|uk|me|biz|info)\b(?:\/[^\s)\]>"”]*)?/giu

const PROMISES: [RegExp, string][] = [
  [/\bguarant(?:ee|ees|eed)\b/gi, "a guarantee"],
  [/\bwarrant(?:y|ies)\b/gi, "a warranty"],
  [/\bdiscount(?:s|ed)?\b/gi, "a discount"],
  [/\brefund(?:s|ed|able)?\b|\bmoney[- ]back\b|\brisk[- ]free\b/gi, "a refund"],
  [/\bfree of charge\b|\bat no (?:extra |additional )?(?:cost|charge)\b|\bcomplimentary\b|\bfor free\b|\bfree (?:support|training|maintenance|hosting|updates?|upgrades?|trial|consultation|set-?up|installation|migration)\b/gi, "something free"],
  [/\bfor life\b|\blifetime\b|\bunlimited\b/gi, "something without a limit"],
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

export type Figure = { text: string; value: number; kind: string | null; money: boolean }

/** Every number with what it counts: a currency, a percentage, a length of time, or nothing in particular. */
export function figuresIn(text: string): Figure[] {
  const found: Figure[] = []
  const unitAfter = (end: number) => UNIT.exec(text.slice(end, end + 40))
  for (const m of text.matchAll(NUMBER)) {
    const value = Number(m[2].replace(/,/g, "")) * (m[3] ? SCALE[m[3].toLowerCase()] : 1)
    const money = CURRENCY[(m[1] ?? m[5] ?? "").trim().toLowerCase()]
    const unit = money || m[4] ? null : unitAfter(m.index + m[0].length)
    found.push({ text: (m[0] + (unit?.[0] ?? "")).trim(), value, kind: money ?? (m[4] ? "%" : unit ? unitName(unit[1]) : null), money: Boolean(money) })
  }
  for (const m of text.matchAll(WORD)) {
    const [whole, tens, units, small, scale, currency] = m
    const money = currency ? CURRENCY[currency.toLowerCase()] : undefined
    const unit = money ? null : unitAfter(m.index + whole.length)
    // "One" is mostly an ordinary word, so it only counts with something after it.
    if (small?.toLowerCase() === "one" && !unit && !scale) continue
    const value = (tens ? TENS[tens.toLowerCase()] + (units ? SMALL[units.toLowerCase()] : 0) : SMALL[small.toLowerCase()]) * (scale ? SCALE[scale.toLowerCase()] : 1)
    const next = money ? "" : unit?.[0] ?? /^[ -]\w+/.exec(text.slice(m.index + whole.length))?.[0] ?? ""
    found.push({ text: whole + next, value, kind: money ?? (unit ? unitName(unit[1]) : null), money: Boolean(money) })
  }
  return found
}

/**
 * "We will build three things:" above a list of exactly three is Claude counting its own list, not a
 * claim. Only plain words such as "things" or "parts" count, and only if the number is right. A line
 * like "three branches:" still has to be in the inputs.
 */
const LIST_AFTER = /^(.*:)[ \t]*\n\s*((?:(?:[-*•]|\d+[.)])[ \t].*(?:\n[ \t]*\n?|$))+)/gm
function withoutListCounts(text: string): string {
  return text.replace(LIST_AFTER, (whole, intro: string, list: string) => {
    const items = list.split("\n").filter((l) => /^(?:[-*•]|\d+[.)])\s/.test(l)).length
    const word = Object.keys(SMALL).find((w) => SMALL[w] === items)
    const count = new RegExp(`\\b(?:${word ? `${word}|` : ""}${items})\\s+(?:(?:main|key|clear|simple|connected)\\s+)?(?:things|parts|pieces|items|steps|points|areas)\\b`, "i")
    return intro.replace(count, "these") + whole.slice(intro.length)
  })
}

const REASON = (f: Figure) =>
  f.kind === null ? "This number is not in the inputs." : f.kind === "%" ? "This percentage is not in the inputs."
    : f.money ? "This amount is not in the inputs." : "This length of time is not in the inputs."

/**
 * `form` is what the salesperson typed in the form, `asked` what they typed in a rewrite request. `notes` is the supporting
 * material. Both can back up a figure, except an amount of money: notes often hold a price that
 * was only discussed, or how low we would go, so an amount must be in the form.
 */
export function findUnsupported(text: string, form: string[], notes: string[] = [], asked = ""): Warning[] {
  const without = unsupported(text, form, notes)
  if (!asked.trim() || !without.length) return without
  const with_ = new Set(unsupported(text, [...form, asked], notes).map((w) => w.text))
  return without.flatMap((w) => {
    if (with_.has(w.text)) return [w]
    // What the salesperson asked for in a rewrite backs up a date or a length of time. Money, percentages and
    // promises are terms, so they have to be in the form, where the approver sees them.
    const [figure] = figuresIn(w.text)
    const terms = /amount|percentage|mentions/.test(w.reason) || Boolean(figure && (figure.money || (figure.kind === null && figure.value >= 1000)))
    return terms ? [{ text: w.text, reason: "This came from a rewrite request, and is not in the form." }] : []
  })
}

function unsupported(text: string, form: string[], notes: string[]): Warning[] {
  const given = [...form, ...notes].join("\n")
  const lower = given.toLowerCase()
  const inForm = figuresIn(form.join("\n"))
  const inNotes = figuresIn(notes.join("\n"))
  const backs = (f: Figure) => (k: Figure) => k.value === f.value && (!f.kind || k.kind === f.kind)
  const warnings = new Map<string, string>()
  // List numbering at the start of a line is layout, not a claim. "24/7" has its own rule below.
  const body = withoutListCounts(text).replace(/^\s*\d+[.)]\s+/gm, "")

  for (const f of figuresIn(body.replace(/\b24\s?\/\s?7\b/g, " "))) {
    if (inForm.some(backs(f))) continue
    const noted = inNotes.filter(backs(f))
    if (!noted.length) warnings.set(f.text, REASON(f))
    else if (/^\d{9,}$/.test(f.text)) warnings.set(f.text, "This looks like a phone or account number from the notes. Check that the client should see it.")
    else if (f.money || noted.every((k) => k.money)) warnings.set(f.text, "This amount is in the notes, but not in the form. Check that the client should see it.")
  }
  for (const m of body.matchAll(MONTH)) {
    if (!lower.includes(m[1].toLowerCase()) && !new RegExp(`\\b${m[1].slice(0, 3)}\\b`, "i").test(given)) {
      warnings.set(m[1], "This date is not in the inputs.")
    }
  }
  for (const m of body.matchAll(MAY)) if (m[0].includes("May") && !/\bMay\b/.test(given)) warnings.set(m[0], "This date is not in the inputs.")
  for (const m of body.matchAll(SOON)) if (!lower.includes(m[0].toLowerCase())) warnings.set(m[0], "This length of time is not in the inputs.")
  for (const m of body.matchAll(/\[[^\]\n]{2,60}\]/g)) if (!lower.includes(m[0].toLowerCase())) warnings.set(m[0], "This is a placeholder, not text for a client.")
  for (const m of body.matchAll(ADDRESS)) {
    const address = m[0].replace(/[.,;:!?]+$/, "")
    if (!lower.includes(address.toLowerCase())) warnings.set(address, "This address is not in the inputs.")
  }
  for (const [pattern, what] of PROMISES) {
    for (const m of body.matchAll(pattern)) {
      if (!lower.includes(m[0].toLowerCase())) warnings.set(m[0], `This mentions ${what} that is not in the inputs.`)
    }
  }
  return [...warnings].map(([t, reason]) => ({ text: t, reason }))
}
