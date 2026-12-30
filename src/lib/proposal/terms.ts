import { today } from "@/lib/today"
import { readDate } from "@/lib/notes/dates"
import { figuresIn } from "./claims"
import type { FieldKey } from "./fields"
import { oddPrice, priceFields, priceProblem } from "./price"

/**
 * What can never be right in a field is refused, on the form and on the server (`refuse`). What is only
 * unusual is pointed out to the salesperson and the approver, and stays their decision (`odd`).
 */
const LETTER = /\p{L}/u, LETTER_OR_DIGIT = /[\p{L}\p{N}]/u
const MINUS = "[-\u2212\u2013]"
const TIME = "(?:(?:working|business|calendar)\\s+)?(?:hours?|hrs?|days?|weeks?|wks?|months?|mths?|years?|yrs?)"
/** The whole field is one amount below zero, such as "-500" or "NGN -500". A dash in front of a line of words is a bullet. */
const NEGATIVE_PRICE = new RegExp(`^(?:${MINUS}\\s?)(?:[₦$€£₵#N]|NGN|USD|EUR|GBP)?\\s?\\d[\\d,.]*\\s?(?:k|m|million|thousand|naira|dollars?)?$|^(?:[₦$€£₵#N]|NGN|USD|EUR|GBP)\\s?${MINUS}\\s?\\d[\\d,.]*$`, "iu")
const NEGATIVE_TIME = new RegExp(`^${MINUS}\\d+(?:\\.\\d+)?\\s*(?:${TIME})?$`, "iu")
const ZERO_TIME = new RegExp(`^(?:0+(?:\\.0+)?|zero|no)\\s*${TIME}$|^0+$`, "iu")
/** A minus right before an amount inside a longer text. Not a bullet at the start of a line, a range or "-50%". */
const MINUS_INSIDE = /(?<![\p{L}\p{N}%)][ \t]*)(?<!^[ \t]*)[-\u2212](?=[₦$€£₵#N]?\d)(?!\d+(?:\.\d+)?\s?%)|[₦$€£₵]\s?[-\u2212]\s?\d/mu
const BAD_COMMAS = /\d,\d{1,2}(?![\d])|\d,\d{4,}/
const PLACEHOLDER = /^\W*(?:tbd|tbc|n\/?a|none|unknown|not sure(?: yet)?|idk|(\w)\1{3,}|xx+|asdf\w*|lorem ipsum.*|test(?:ing)?)\W*$|\[(?:insert|add|your|enter)\b[^\]]*\]|\{\{.*\}\}/i
/** Days of a long time, and a full date with its year, such as "3 March 2025", "March 3, 2025" or "03/03/2025". */
const DAYS: Record<string, number> = { day: 1, week: 7, month: 30, year: 365 }
const FULL_DATE = /\b(?:\d{1,2}(?:st|nd|rd|th)?(?: of)? [a-z]{3,9}|[a-z]{3,9} \d{1,2}(?:st|nd|rd|th)?),? 20\d\d\b|\b20\d\d-\d\d-\d\d\b|\b\d{1,2}[/-]\d{1,2}[/-]20\d\d\b/gi
/** Words, counting each Chinese, Japanese or Korean character as one. */
const words = (s: string) => s.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|[\p{L}\p{N}]\S*/gu)?.length ?? 0
const TYPOS: Record<string, string> = {
  "gmial.com": "gmail.com", "gmal.com": "gmail.com", "gmai.com": "gmail.com", "gamil.com": "gmail.com", "gnail.com": "gmail.com", "gmail.co": "gmail.com", "gmail.cm": "gmail.com",
  "yaho.com": "yahoo.com", "yahooo.com": "yahoo.com", "yahoo.co": "yahoo.com", "hotmial.com": "hotmail.com", "hotmai.com": "hotmail.com", "outlok.com": "outlook.com", "outook.com": "outlook.com",
}

/** Why this value cannot be saved, or null. An empty field is always fine here: it means "not known yet". */
export function refuse(key: FieldKey, value: string): string | null {
  const v = value.trim()
  if (!v) return null
  switch (key) {
    case "client_name": case "salesperson_name":
      if (!LETTER.test(v)) return "Enter a name."
      return /[<>@{}]/.test(v) ? "A name cannot have @, < or > in it." : null
    case "company_name":
      if (!LETTER_OR_DIGIT.test(v)) return "Enter the company name."
      return /[<>{}]/.test(v) ? "A company name cannot have < or > in it." : null
    case "client_email":
      return /^\.|\.\.|\.@/.test(v) ? "Enter a full email address, such as ada@example.com." : null
    case "date_of_call":
      if (v > today()) return "The call cannot be in the future. Choose the day it took place."
      return v < "2020-01-01" ? "Check the year of this date." : null
    case "proposed_timeline":
      if (NEGATIVE_TIME.test(v) || ZERO_TIME.test(v)) return "The timeline has to be more than zero, such as 3 weeks."
      return LETTER_OR_DIGIT.test(v) ? null : "Write the timeline in words, or leave it empty."
    case "estimated_pricing":
      if (NEGATIVE_PRICE.test(v)) return "The price cannot be below zero."
      return priceProblem(priceFields(v))?.why ?? null
    default:
      return /\p{L}[^]*\p{L}/u.test(v) ? null : "Write a few words, or leave it empty."
  }
}

/** What looks unusual in this value, or null. Shown under the field, on the section it is printed in, and to the approver. */
export function odd(key: FieldKey, value: string): string | null {
  const v = value.trim()
  if (!v) return null
  // Values saved before a rule existed are pointed out too.
  const wrong = refuse(key, v)
  if (wrong) return wrong
  if (key !== "client_email" && PLACEHOLDER.test(v)) return "This looks like a placeholder. Leave it empty if you do not know yet."
  if (key === "client_email") {
    const domain = v.split("@")[1]?.toLowerCase() ?? "", right = TYPOS[domain] ?? (domain.endsWith(".con") ? domain.replace(/\.con$/, ".com") : null)
    return right ? `Did you mean ${v.split("@")[0]}@${right}?` : null
  }
  if (key === "date_of_call") {
    const days = (Date.parse(today()) - Date.parse(v)) / 86_400_000
    return days > 180 ? "This call was more than six months ago. Check the date." : null
  }
  if (key === "proposed_timeline") {
    if (/^\d+(?:\.\d+)?(?:\s*(?:-|–|to)\s*\d+)?$/.test(v)) return "Say whether this is days, weeks or months."
    if (MINUS_INSIDE.test(v)) return "There is a minus before a number. Check it."
    const past = v.match(FULL_DATE)?.find((d) => (readDate(d, today()) ?? "9999") < today())
    if (past) return `${past} has already passed. Check the date.`
    const long = figuresIn(v).find((f) => f.value * (DAYS[f.kind ?? ""] ?? 0) > 3 * 365)
    return long ? `“${long.text}” is more than three years. Check the number.` : null
  }
  if (key === "estimated_pricing") {
    const price = priceFields(v)
    if (PLACEHOLDER.test(price.terms)) return "The payment terms look like a placeholder. Leave them empty if you do not know yet."
    if (MINUS_INSIDE.test(price.terms)) return "There is a minus before an amount. Check it."
    if (BAD_COMMAS.test(price.terms)) return "Check the commas in the payment terms."
    return oddPrice(price)
  }
  if (key === "client_needs_summary" || key === "project_scope" || key === "goals_and_objectives") {
    return words(v) < 3 && v.length < 15 ? "This is very short. The proposal is written from it, so say a little more." : null
  }
  return null
}
