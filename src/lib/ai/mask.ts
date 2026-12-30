const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu
/**
 * Starts with +, 0 or Nigeria's 234 and goes on for 10 digits or more, with the usual signs between them. Prices, dates and
 * quantities do not look like that. Two numbers with only a space between them get one label.
 */
const PHONE = /(?<![\d₦$€£#])(?<!\d[.\s-])(?:\+[\s(]?\d|\(?0\d|234[^\S\n]?[789][01]\d)(?:[^\S\n.()/\u2010-\u2015-]?[^\S\n]?[.()/\u2010-\u2015-]?[^\S\n]?\d){7,}(?!\d)/gu
const DATE = /^\d{1,2}[-/. ]\d{1,2}[-/. ]\d{2,4}/

/** Said to the AI, so it knows what the labels are. */
export const ABOUT_LABELS = "Email addresses and phone numbers were replaced by labels such as [phone number 1]. If one belongs in your answer, write its label exactly as it is, and code puts the original back."

/**
 * Keeps email addresses and phone numbers from being sent to the AI. `hide` puts a label in the place of each, and
 * `show` puts them back in the answer, so a text or a quote that needs one still gets the right one. Names stay: the text
 * is about them, and without them the rest of the notes would still show who the client is.
 */
export function hider() {
  const labels = new Map<string, string>()
  const label = (kind: string, value: string) => {
    if (!labels.has(value)) labels.set(value, `[${kind} ${[...labels.values()].filter((l) => l.startsWith(`[${kind}`)).length + 1}]`)
    return labels.get(value)!
  }
  const hide = (text: string) => text.replace(EMAIL, (v) => label("email address", v)).replace(PHONE, (v) => (DATE.test(v) ? v : label("phone number", v)))
  const show = (answer: unknown): unknown => {
    if (typeof answer === "string") return [...labels].reduce((text, [value, name]) => text.replaceAll(name, () => value), answer)
    if (Array.isArray(answer)) return answer.map(show)
    return answer && typeof answer === "object" ? Object.fromEntries(Object.entries(answer).map(([k, v]) => [k, show(v)])) : answer
  }
  return { hide, show }
}
