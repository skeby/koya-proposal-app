import { today } from "@/lib/today"
import { figuresIn } from "./claims"
import type { FieldKey } from "./fields"

/**
 * What can never be right in a field is refused, on the form and on the server (`refuse`). What is only
 * unusual is pointed out to the salesperson and the approver, and stays their decision (`odd`).
 */
const LETTER = /\p{L}/u, LETTER_OR_DIGIT = /[\p{L}\p{N}]/u
const MINUS = "[-\u2212\u2013]"
const MONEY_MARK = /[₦$€£₵¥₹]|(?<!\p{L})(?:=N=|N\s?(?=\d)|#\s?(?=\d))|(?<!\p{L})(?:NGN|USD|EUR|GBP|GHS|KES|KSh|ZAR|XOF|XAF|CFA|CAD|AED|naira|kobo|dollars?|euros?|pounds?|cedis?|shillings?|rands?|francs?)(?!\p{L})/iu
const TIME = "(?:(?:working|business|calendar)\\s+)?(?:hours?|hrs?|days?|weeks?|wks?|months?|mths?|years?|yrs?)"
/** The whole field is one amount below zero, such as "-500" or "NGN -500". A dash in front of a line of words is a bullet. */
const NEGATIVE_PRICE = new RegExp(`^(?:${MINUS}\\s?)(?:[₦$€£₵#N]|NGN|USD|EUR|GBP)?\\s?\\d[\\d,.]*\\s?(?:k|m|million|thousand|naira|dollars?)?$|^(?:[₦$€£₵#N]|NGN|USD|EUR|GBP)\\s?${MINUS}\\s?\\d[\\d,.]*$`, "iu")
const NEGATIVE_TIME = new RegExp(`^${MINUS}\\d+(?:\\.\\d+)?\\s*(?:${TIME})?$`, "iu")
const ZERO_TIME = new RegExp(`^(?:0+(?:\\.0+)?|zero|no)\\s*${TIME}$|^0+$`, "iu")
/** A minus right before an amount inside a longer text. Not a bullet at the start of a line, a range or "-50%". */
const MINUS_INSIDE = /(?<![\p{L}\p{N}%)][ \t]*)(?<!^[ \t]*)[-\u2212](?=[₦$€£₵#N]?\d)(?!\d+(?:\.\d+)?\s?%)|[₦$€£₵]\s?[-\u2212]\s?\d/mu
const BAD_COMMAS = /\d,\d{1,2}(?![\d])|\d,\d{4,}/
const PHONE = /(?<!\d)(?:\+?234|0)[789][01]\d{8}(?!\d)/
/** Words that explain why there is no amount, such as "Free pilot" or "To be agreed after discovery". */
const NO_AMOUNT_NEEDED = /free|waive|pro ?bono|complimentary|no (?:charge|cost)|agree|confirm|discuss|quote|scop|invoice|retainer|hourly|rate card|attached|includ/i
const PLACEHOLDER = /^\W*(?:tbd|tbc|n\/?a|xx+|asdf\w*|lorem ipsum.*|test(?:ing)?)\W*$|\[(?:insert|add|your|enter)\b[^\]]*\]|\{\{.*\}\}/i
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
      return LETTER_OR_DIGIT.test(v) ? null : "Write the price, or leave it empty."
    default:
      return LETTER.test(v) ? null : "Write a few words, or leave it empty."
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
    return MINUS_INSIDE.test(v) ? "There is a minus before a number. Check it." : null
  }
  if (key === "estimated_pricing") {
    if (MINUS_INSIDE.test(v)) return "There is a minus before an amount. Check it."
    if (PHONE.test(v.replace(/[\s-]/g, "")) && !MONEY_MARK.test(v)) return "This looks like a phone number, not a price."
    if (BAD_COMMAS.test(v)) return "Check the commas in the amount."
    const amounts = figuresIn(v).filter((f) => f.kind !== "%" && (f.money || f.kind === null))
    if (/\d/.test(v) && amounts.length && !MONEY_MARK.test(v)) return "There is no currency. Add one, such as ₦ or $."
    if (amounts.length && amounts.every((f) => f.value === 0)) return "The price is zero. Check that this is meant."
    if (!amounts.length && !MONEY_MARK.test(v) && !NO_AMOUNT_NEEDED.test(v)) return "There is no amount here."
  }
  return null
}
