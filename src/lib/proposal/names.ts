import type { Intake } from "@/lib/types"

/**
 * Keeps names in the written text the same as in the form. The text is stored as plain words, without tags:
 * when a name changes in the form, this swaps it in the text, and whatever cannot be swapped safely is flagged.
 */
type Names = Pick<Intake, "company_name" | "client_name" | "salesperson_name">

const TITLES = /^(?:(?:mr|mrs|ms|miss|dr|prof|chief|engr|barr|pastor|alhaji|alhaja|hajia|sir|madam|mallam)\.?\s+)+/i
const SUFFIX = /[\s,]+(?:ltd|limited|plc|inc|llc|llp|gmbh|nig(?:eria)?\.?\s+(?:ltd|limited|plc)|& co|and co|enterprises?)\.?$/i
const tidy = (s: string) => s.trim().replace(/\s+/g, " ")
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+")

/** "QA Edge Case Ltd" is also written as "QA Edge Case". */
const withoutSuffix = (company: string) => tidy(company).replace(SUFFIX, "")
export const firstName = (person: string) => tidy(person).replace(TITLES, "").split(" ")[0] ?? ""

/** The name as whole words, and not as part of a web address. */
const whole = (name: string, flags: string) => new RegExp(`(?<![\\p{L}\\p{N}@/_-])(?<!\\p{L}\\.)${escape(name)}(?![\\p{L}\\p{N}@_-])(?!\\.\\p{L})`, flags)
/** The same, but not at the start of a longer name: "Kora" is not "Kora Pay". */
const alone = (name: string) => new RegExp(whole(name, "gu").source + "(?![ \\t]+[\\p{Lu}\\p{N}])", "gu")
const DAYS = /^(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december)$/i
/**
 * A first name on its own is often an ordinary word (Will, Peace, Sunday), so it only counts where someone is spoken to:
 * after a greeting, at the start of a line, or at the end of a sentence with a thank you in it. In "Friday, Saturday, Sunday,
 * and on holidays" it is a day, so a name that is also a day or a month needs the greeting. Anything else is flagged.
 */
const spokenTo = (first: string) => {
  const greeting = "\\b(?:Dear|Hi|Hello|Thank you|Thanks)[ \\t]"
  const place = DAYS.test(first) ? greeting : `(?:^|\\n)|${greeting}|\\b[Tt]hank[^.!?\\n]*,[ \\t](?=${escape(first)}[.!?])`
  return new RegExp(`(${place})${escape(first)}(?=[,.!?]|[ \\t]*(?:\\n|$))`, "gu")
}

/** Company names of one word that also start ordinary sentences in a proposal: "Access to your calendar is needed." */
const ORDINARY = new Set("access analysis automation booking build content customer customers dashboard data delivery design feedback focus growth help impact integration launch maintenance management marketing onboarding operations payment payments planning pricing progress project quality records reminder reminders reporting reports results review sales scope security service services setup software solution solutions stock success support system systems team testing time tools tracking training updates value website work workflow".split(" "))
const isOrdinary = (company: string, text: string) => {
  const word = withoutSuffix(company).toLowerCase()
  return !word.includes(" ") && (ORDINARY.has(word) || whole(word, "u").test(text))
}
/** In the middle of a sentence, where a capital means a name. */
const MIDWAY = "(?<=[\\p{L}\\p{N},)][ \\t])"

const same = (a: string, b: string) => tidy(a) === tidy(b)

/** The text with the old names replaced by the new ones. */
export function renameIn(text: string, was: Names, now: Names): string {
  let out = text
  if (!same(was.company_name, now.company_name) && tidy(was.company_name) && tidy(now.company_name)) {
    // The new name can hold the old one, as in "Kora" to "Kora Schools". What already says the new name is left alone.
    const holds = whole(withoutSuffix(was.company_name), "iu").test(now.company_name)
    const [mark, unmark] = [(s: string) => (holds ? s.replace(whole(tidy(now.company_name), "gu"), "\u0001") : s), (s: string) => s.replaceAll("\u0001", () => tidy(now.company_name))]
    const midway = isOrdinary(was.company_name, text) ? MIDWAY : ""
    out = mark(out).replace(new RegExp((SUFFIX.test(was.company_name) ? "" : midway) + whole(tidy(was.company_name), "gu").source + (SUFFIX.test(was.company_name) ? "" : "(?![ \\t]+[\\p{Lu}\\p{N}])"), "gu"), "\u0001")
    const short = withoutSuffix(was.company_name)
    if (short.length > 2) out = out.replace(new RegExp(midway + alone(short).source, "gu"), "\u0001")
    out = unmark(out)
  }
  for (const key of ["client_name", "salesperson_name"] as const) {
    if (same(was[key], now[key]) || !tidy(was[key]) || !tidy(now[key])) continue
    if (tidy(was[key]).includes(" ")) out = out.replace(whole(tidy(was[key]), "gu"), () => tidy(now[key]))
    const [old, next] = [firstName(was[key]), firstName(now[key])]
    if (key === "client_name" && old && next && old !== next) out = out.replace(spokenTo(old), (_, before: string) => before + next)
  }
  return out
}

/** Old names that are still in the text, for a person to look at. */
export function oldNamesIn(text: string, was: Partial<Names>, now: Names): { text: string; reason: string }[] {
  const found = new Map<string, string>()
  const look = (old: string, current: string, what: string, flags = "giu") => {
    if (old.length < 3) return
    const holds = Boolean(tidy(current)) && whole(old, "iu").test(current)
    const rest = holds ? text.replace(whole(tidy(current), "giu"), " ") : text
    const hit = whole(old, flags).exec(rest)
    if (hit) found.set(hit[0], `The form no longer has this ${what}. It says ${tidy(current) || "nothing"} now.`)
  }
  if (was.company_name && !same(was.company_name, now.company_name)) {
    look(tidy(was.company_name), now.company_name, "company name")
    if (!found.size) look(withoutSuffix(was.company_name), now.company_name, "company name")
  }
  for (const [key, what] of [["client_name", "contact"], ["salesperson_name", "salesperson"]] as const) {
    const old = was[key]
    if (!old || same(old, now[key])) continue
    const before = found.size
    if (tidy(old).includes(" ")) look(tidy(old), now[key], what)
    if (key === "client_name" && found.size === before) look(firstName(old), now[key], what, "gu")
  }
  return [...found].map(([t, reason]) => ({ text: t, reason }))
}
