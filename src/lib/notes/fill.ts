import { findUnsupported } from "@/lib/proposal/claims"
import { cleanText, FIELDS, type FieldKey } from "@/lib/proposal/fields"
import { almostEmail, amountsIn, clientEmails, findInNotes, nameCase } from "./copy"
import { readDate } from "./dates"

export type Source = { name: string; text: string }

/** What Claude returns: quotes to look up, and four fields of arranged prose. */
export type Reading = {
  about_a_client_project: boolean
  instructions_in_notes: boolean
  client_names: string[]
  companies: string[]
  call_date: string
  timeline: string[]
  price: string[]
  price_is_agreed: boolean
  client_needs_summary: string
  project_scope: string
  goals_and_objectives: string
  recommended_services: string
}

export type Filled = { value: string; copied: boolean; line: string | null; notes: string[] }
/** A field left for the person, with the choices the notes offer. */
export type Left = { why: string; options: string[] }
export type Fill = { about: boolean; instructions: boolean; fields: Partial<Record<FieldKey, Filled>>; left: Partial<Record<FieldKey, Left>> }

const NOT_THERE = "Not in your notes."
const MAX = Object.fromEntries(FIELDS.map((f) => [f.key, f.max])) as Record<FieldKey, number>
const same = (a: string, b: string) => a.trim().toLowerCase().replace(/\s+/g, " ") === b.trim().toLowerCase().replace(/\s+/g, " ")

export function buildFill(r: Reading, sources: Source[], ctx: { today: string; salesperson: string; ours: string[] }): Fill {
  const notes = sources.map((s) => s.text).join("\n\n")
  const fill: Fill = { about: r.about_a_client_project, instructions: r.instructions_in_notes, fields: {}, left: {} }
  if (!fill.about) return fill
  const put = (key: FieldKey, value: string, copied: boolean, line: string | null = null, extra: string[] = []) => {
    if (copied && value.length > MAX[key]) fill.left[key] = { why: "What your notes say is too long for this field. Type a shorter version.", options: [] }
    else fill.fields[key] = { value, copied, line: line && !same(line, value) ? line : null, notes: extra }
  }
  const leave = (key: FieldKey, why: string, options: string[] = []) => { fill.left[key] = { why, options: options.slice(0, 4) } }

  // Addresses are found by code alone, so a near miss is never tidied into a wrong one.
  const emails = clientEmails(notes, ctx.ours)
  if (emails.length === 1) put("client_email", emails[0], true)
  else if (emails.length) leave("client_email", `Your notes have ${emails.length} addresses. Choose the client's.`, emails)
  else {
    const almost = almostEmail(notes)
    leave("client_email", almost ? `“${almost}” in your notes is not a complete address.` : NOT_THERE)
  }

  const copyName = (key: "client_name" | "company_name", quotes: string[], what: string, isOurs: (s: string) => boolean) => {
    const found = [...new Map(quotes.flatMap((q) => findInNotes(q, notes) ?? []).filter((m) => !isOurs(m.text)).map((m) => [m.text.toLowerCase(), nameCase(m.text)])).values()]
    if (found.length === 1) put(key, found[0], true)
    else if (found.length) leave(key, `Your notes name more than one ${what}. Choose one.`, found)
    else leave(key, NOT_THERE)
  }
  copyName("client_name", r.client_names, "client", (s) => same(s, ctx.salesperson))
  copyName("company_name", r.companies, "company", (s) => /^koya(?: talent)?$/i.test(s.trim()))

  if (r.call_date.trim()) {
    const words = findInNotes(r.call_date, notes)
    const date = words && readDate(words.text, ctx.today)
    if (date) put("date_of_call", date, false)
    else if (words) leave("date_of_call", `Your notes say “${words.text}”. Check the date.`)
  }

  const quoted = (quotes: string[]) => quotes.slice(0, 3).map((q) => findInNotes(q, notes))
  const time = quoted(r.timeline)
  if (!time.length) leave("proposed_timeline", NOT_THERE)
  else if (time.some((t) => !t)) leave("proposed_timeline", "Your notes mention a timeline, but it could not be copied word for word. Type it.")
  else put("proposed_timeline", time.map((t) => t!.text).join(", "), true, time.map((t) => t!.line).filter((l, i, all) => all.indexOf(l) === i).join(" … "))

  const price = quoted(r.price)
  const amounts = amountsIn(notes)
  if (!price.length && !amounts.length) leave("estimated_pricing", NOT_THERE)
  else {
    const value = price.length && price.every(Boolean) ? price.map((p) => p!.text).join(", ") : null
    const options = [...(value && /\d/.test(value) ? [value] : []), ...amounts.map((a) => a.text).filter((t) => !value?.includes(t))]
    const line = price.flatMap((p) => p?.line ?? []).filter((l, i, all) => all.indexOf(l) === i).join(" … ")
    if (!value || !/\d/.test(value)) leave("estimated_pricing", options.length ? "Your notes mention money, but not clearly the price. Choose or type it." : "Your notes mention a price, but it could not be copied word for word. Type it.", options)
    else if (amounts.length > 1) leave("estimated_pricing", `Your notes mention ${amounts.length} amounts. Choose the price for the client.`, options)
    else if (!r.price_is_agreed) leave("estimated_pricing", `Your notes discuss a price but do not say it is the one to offer: “${line}”`, options)
    else put("estimated_pricing", value, true, line)
  }

  for (const key of ["client_needs_summary", "project_scope", "goals_and_objectives", "recommended_services"] as const) {
    const value = cleanText(r[key]).replace(/\s*—\s*/g, ", ")
    if (!value) { leave(key, NOT_THERE); continue }
    put(key, value, false, null, findUnsupported(value, [notes]).map((w) => `“${w.text}” is not in your notes. Check it.`))
  }
  return fill
}
