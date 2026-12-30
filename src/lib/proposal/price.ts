import { figuresIn } from "./claims"

/**
 * The price is four fields in the form: currency, amount, an optional higher amount for a range, and payment terms. It is
 * saved and printed as one line in a fixed form, "₦1,600,000 to ₦2,000,000, half upfront", which `splitPrice` reads back
 * exactly. So the proposal, the PDF, the AI and the checks still get one line, and it always holds a number that was checked.
 */
export const CURRENCIES = [
  // `low` is an amount so small for a project that a few zeros are probably missing.
  { code: "NGN", mark: "₦", name: "Naira", low: 10_000 }, { code: "USD", mark: "$", name: "US dollar", low: 50 }, { code: "GBP", mark: "£", name: "Pound", low: 50 }, { code: "EUR", mark: "€", name: "Euro", low: 50 },
  { code: "GHS", mark: "GHS ", name: "Ghana cedi", low: 200 }, { code: "KES", mark: "KES ", name: "Kenya shilling", low: 2_000 }, { code: "ZAR", mark: "ZAR ", name: "Rand", low: 500 }, { code: "XOF", mark: "XOF ", name: "CFA franc", low: 10_000 },
] as const
export type Currency = (typeof CURRENCIES)[number]["code"]
/** Amounts as they stand in their boxes, such as "1,600,000". Empty means not filled in. */
export type Price = { currency: Currency; amount: string; upTo: string; terms: string }
export type PricePart = "amount" | "upTo" | "terms"
export const NO_PRICE: Price = { currency: "NGN", amount: "", upTo: "", terms: "" }
export const MAX_AMOUNT = 100_000_000_000
export const MAX_TERMS = 500

const infoOf = (code: Currency) => CURRENCIES.find((c) => c.code === code)!
const digits = (n: string) => Number(n.replace(/,/g, "") || NaN)
/** "₦200,000 a month" and "₦3,000,000 before VAT" read on without a comma. */
const READS_ON = /^(?:per|an?|each|every|monthly|yearly|before|plus|excluding|including|excl\.?|incl\.?)(?=\s|$)/i

const group = (whole: string) => whole.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",")
const written = (n: number) => { const [whole, part] = (Math.round(n * 100) / 100).toFixed(2).split("."); return group(whole) + (part === "00" ? "" : `.${part}`) }
/** Null for a number too large to write exactly. */
const fits = (n: number) => (n < 1e15 ? written(n) : null)

/** The line that is saved. Also written for a price that is not complete yet, so nothing typed is lost. */
export function writePrice({ currency, amount, upTo, terms }: Price): string {
  const { mark } = infoOf(currency)
  if (!amount && !upTo && !terms) return currency === "NGN" ? "" : mark
  return mark + amount + (upTo ? ` to ${mark}${upTo}` : "") + (terms ? (amount && READS_ON.test(terms) ? " " : ", ") + terms : "")
}

const BOX = "(?:\\d{1,3}(?:,\\d{3})*)?(?:\\.\\d{0,2})?"
const LINE = new RegExp(`^(${BOX})(?: to (\\D{1,4})(${BOX}))?(?:(, | )([\\s\\S]+))?$`)

/** The exact opposite of writePrice. Null for any other text. */
export function splitPrice(text: string): Price | null {
  if (!text) return NO_PRICE
  for (const { code, mark } of CURRENCIES) {
    if (!text.startsWith(mark)) continue
    const m = LINE.exec(text.slice(mark.length))
    if (!m || (m[2] && (m[2] !== mark || !m[3])) || (m[4] === " " && !(m[1] && READS_ON.test(m[5])))) return null
    return { currency: code, amount: m[1], upTo: m[3] ?? "", terms: m[5] ?? "" }
  }
  return null
}

const SCALE: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, mil: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9 }
const DOTS = /(?<![\d.,])\d{1,3}(?:\.\d{3}){2,}(?![\d.])/g

/** What an amount box shows after a key or a paste: only digits, with commas. "1.6m" becomes 1,600,000. Null if it is not an amount. */
export function typeAmount(raw: string): string | null {
  const s = raw.replace(/\s+/g, "").replace(DOTS, (n) => n.replaceAll(".", ""))
  const short = /^(\d[\d,]*(?:\.\d+)?|\.\d+)(k|thousand|m|mn|mil|million|b|bn|billion)$/i.exec(s)
  if (short) return fits(digits(short[1]) * SCALE[short[2].toLowerCase()])
  const m = /^([\d,]*)(\.\d{0,2})?$/.exec(s)
  return m && m[1].replace(/,/g, "").length <= 15 ? group(m[1].replace(/,/g, "")) + (m[2] ?? "") : null
}

const BEFORE: [RegExp, Currency][] = [[/^(?:₦|=N=|NGN|naira|N|#)$/i, "NGN"], [/^(?:US\s?\$|\$|USD)$/i, "USD"], [/^(?:£|GBP)$/i, "GBP"], [/^(?:€|EUR)$/i, "EUR"], [/^(?:GH\s?₵|₵|GHS)$/i, "GHS"], [/^(?:KES|KSh)$/i, "KES"], [/^(?:R|ZAR)$/i, "ZAR"], [/^(?:XOF|CFA)$/i, "XOF"]]
const AFTER: [RegExp, Currency][] = [[/^(?:naira|NGN)$/i, "NGN"], [/^(?:(?:US )?dollars?|USD)$/i, "USD"], [/^(?:pounds?|GBP)$/i, "GBP"], [/^(?:euros?|EUR)$/i, "EUR"], [/^(?:cedis?|GHS)$/i, "GHS"], [/^(?:shillings?|KES)$/i, "KES"], [/^(?:rands?|ZAR)$/i, "ZAR"], [/^(?:XOF|CFA)$/i, "XOF"]]
const currencyOf = (word: string | undefined, list: [RegExp, Currency][]) => list.find(([re]) => re.test((word ?? "").trim()))?.[1]
const MARK = "₦|=N=|US\\s?\\$|\\$|€|£|GH\\s?₵|₵|#|(?:NGN|USD|EUR|GBP|GHS|KES|KSh|ZAR|XOF|CFA|naira|N|R)(?=\\s?\\d)"
const NUM = "\\d[\\d,]*(?:\\.\\d+)?"
const SIZE = "thousand|million|billion|mil|mn|bn|k|m|b"
const NAME = "naira|(?:US )?dollars?|euros?|pounds?|cedis?|shillings?|rands?|NGN|USD|EUR|GBP|GHS|KES|ZAR|XOF|CFA"
const ONE = `(${MARK})?\\s?(${NUM})(?:\\s?(${SIZE})\\b)?(?:\\s?(${NAME})\\b)?`
const FIRST = new RegExp(`^${ONE}`, "i")
const SECOND = new RegExp(`^\\s?(-|–|—|to|and)\\s?${ONE}(?!\\s?%)`, "i")
const OTHER = new RegExp(`^\\s?(?:or|\\/)\\s?${ONE}`, "i")
/** Words before a price that say nothing about it. "From" and "about" do, so a price behind them is left for a person. */
const LEAD = /^(?:(?:the|our|a|we|quote|quoted|offer|offered|agreed|fixed|final|total|whole|full|project|price|pricing|cost|costs|fee|budget|is|of|at|for)\b[\s:]*)+/i

/**
 * Reads a price that people wrote in their own way: in notes, in a line pasted into the amount box, and in proposals from
 * before there were separate fields. Null when any of it is in doubt. `assume` is the currency when none is named.
 */
export function readPrice(text: string, assume?: Currency): Price | null {
  const exact = splitPrice(text)
  if (exact?.amount) return exact
  const s = text.trim().replace(DOTS, (n) => n.replaceAll(".", "")).replace(/(?<=[₦$€£₵]\s?)\d{1,3}(?: \d{3})+(?!\d)/g, (n) => n.replaceAll(" ", "")).replace(LEAD, "")
  const between = /^(between|from)\s+/i.exec(s)
  const start = between ? s.slice(between[0].length) : s
  const a = FIRST.exec(start)
  if (!a || /,\d{1,2}(?!\d)|,\d{4,}/.test(a[2])) return null
  let rest = start.slice(a[0].length)
  const b = SECOND.exec(rest)
  // "₦2m to ₦3m" is a range. "₦1,200,000 -50% upfront" and "₦900,000 to 3 branches" are not, and "and" only is one after "between".
  const range = b && (b[2] || b[4] || b[5] || digits(b[3]) >= 1000) && (b[1].toLowerCase() !== "and" || between) ? b : null
  if (between && !range) return null
  if (range) rest = rest.slice(range[0].length)
  // A number that goes on, such as "₦1.2.3", or a second price, such as "₦5,000 or ₦4,000", was not understood.
  if (/^(?:\d|[.,]\d|\s?%|\s?(?:hundred|thousand|million|billion)\b)/i.test(rest) || OTHER.test(rest)) return null
  const named = [currencyOf(a[1], BEFORE), currencyOf(a[4], AFTER), range && currencyOf(range[2], BEFORE), range && currencyOf(range[5], AFTER)].filter(Boolean) as Currency[]
  if (new Set(named).size > 1) return null
  const currency = named[0] ?? assume
  // Without a currency, "3 payments" and "5 weeks" are not prices.
  if (!currency || (!named.length && digits(a[2]) < 1000 && !a[3] && !range?.[4])) return null
  const scale = (word?: string) => SCALE[(word ?? "").toLowerCase()] ?? 1
  // In "₦2-3m" the "m" belongs to both.
  const low = digits(a[2]) * (a[3] ? scale(a[3]) : range?.[4] && digits(a[2]) < 1000 ? scale(range[4]) : 1)
  const amount = fits(low), upTo = range ? fits(digits(range[3]) * scale(range[4])) : ""
  if (amount === null || upTo === null) return null
  const terms = rest.replace(/^\s?\/\s?(?=[a-z])/i, "per ").replace(/^[\s,;:.–—-]+/, "").trim()
  return { currency, amount, upTo, terms }
}

/** "5." becomes "5" and "1,600.5" becomes "1,600.50". */
const neat = (amount: string) => (Number.isNaN(digits(amount)) ? "" : fits(digits(amount)) ?? amount)

/** The line as it is saved: the fixed form if the text can be read, and the text itself if not. */
export function tidyPrice(text: string): string {
  const t = text.trim()
  if (CURRENCIES.some((c) => c.mark.trim() === t)) return ""
  const p = splitPrice(t) ?? readPrice(t)
  return p ? writePrice({ ...p, amount: neat(p.amount), upTo: neat(p.upTo), terms: p.terms.trim() }) : t
}

/** The form's fields for any saved value. One that cannot be read goes to the terms, so nobody loses it. */
export const priceFields = (text: string): Price => splitPrice(text) ?? readPrice(text) ?? { ...NO_PRICE, terms: text }

/** Only the amount, without the terms: "₦1,600,000" or "₦1,600,000 to ₦2,000,000". Empty without one. */
export function amountLine(text: string): string {
  const p = priceFields(text)
  return p.amount ? writePrice({ ...p, terms: "" }) : ""
}

/** An amount from a box as a number, or null if there is none. */
export const amountOf = (box: string) => (Number.isNaN(digits(box)) ? null : digits(box))

/** The highest amount of the price as a number, or null without one. */
export const topOf = (p: Price) => (p.amount ? Math.max(digits(p.amount), p.upTo ? digits(p.upTo) : 0) : null)

/** Why this price cannot be saved, and at which box. */
export function priceProblem(p: Price): { at: PricePart; why: string } | null {
  const low = digits(p.amount), high = digits(p.upTo)
  if (!p.amount) return p.upTo ? { at: "amount", why: "Enter the lower amount too." } : p.terms.trim() ? { at: "amount", why: "Enter the amount, or clear the payment terms." } : null
  if (Number.isNaN(low)) return { at: "amount", why: "Enter the amount in numbers, such as 1,600,000." }
  if (low > MAX_AMOUNT) return { at: "amount", why: "This amount is too large. Check the zeros." }
  if (p.upTo && !(high > low)) return { at: "upTo", why: "“Up to” has to be higher than the price. Leave it empty for a fixed price." }
  if (high > MAX_AMOUNT) return { at: "upTo", why: "This amount is too large. Check the zeros." }
  if (p.terms.length > MAX_TERMS) return { at: "terms", why: `The payment terms can be up to ${MAX_TERMS} characters.` }
  if (p.terms.trim() && !/[\p{L}\p{N}]/u.test(p.terms)) return { at: "terms", why: "Write the payment terms in words, or leave them empty." }
  return null
}

/** What looks unusual in a price that can be saved, or null. */
export function oddPrice(p: Price): string | null {
  const top = topOf(p)
  if (top === null) return null
  const { mark, low: small } = infoOf(p.currency), low = digits(p.amount)
  if (top === 0) return "The price is zero. Check that this is meant."
  if (low < small) return `${mark}${p.amount} is a very small amount for a project. Check the zeros.`
  if (top > small * 100_000) return `${mark}${written(top)} is a very large amount for a project. Check the zeros.`
  if (top > low * 10) return "The higher amount is more than ten times the lower one. Check the zeros."
  // The terms are free text, so an amount in them can contradict the price.
  const inTerms = figuresIn(p.terms).filter((f) => f.money || (f.kind === null && f.value >= 1000))
  const other = inTerms.find((f) => f.money && f.kind !== p.currency), more = inTerms.find((f) => f.value > top)
  if (other) return `The payment terms mention ${other.text}, which is not in the currency of the price.`
  if (more) return `The payment terms mention ${more.text}, which is more than the price. Check which one is right.`
  return figuresIn(p.terms).some((f) => f.kind === "%" && f.value > 100) ? "The payment terms have a percentage above 100." : null
}
