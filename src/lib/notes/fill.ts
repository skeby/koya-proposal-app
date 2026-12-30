import { figuresIn, findUnsupported } from "@/lib/proposal/claims"
import { cleanText, FIELDS, type FieldKey } from "@/lib/proposal/fields"
import { priceProblem, readPrice, writePrice } from "@/lib/proposal/price"
import { almostEmail, type Amount, amountsIn, clientEmails, findInNotes, type Found, fromAmount, leavesOut, nameCase } from "./copy"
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
  price_in_doubt: boolean
  client_needs_summary: string
  project_scope: string
  goals_and_objectives: string
  recommended_services: string
}

/** `line` is where a copied value came from, if that says more. `cut` is true if the same sentence says more, so a condition may be missing. */
export type Filled = { value: string; copied: boolean; line: string | null; cut: boolean; notes: string[] }
/** A field left for the person, with the choices the notes offer. */
export type Left = { why: string; options: string[] }
export type Fill = { about: boolean; instructions: boolean; fields: Partial<Record<FieldKey, Filled>>; left: Partial<Record<FieldKey, Left>> }

const NOT_THERE = "Not in your notes."
const MAX = Object.fromEntries(FIELDS.map((f) => [f.key, f.max])) as Record<FieldKey, number>
const same = (a: string, b: string) => a.trim().toLowerCase().replace(/\s+/g, " ") === b.trim().toLowerCase().replace(/\s+/g, " ")

/** An amount from the notes as the form writes it: "₦1.6m" is "₦1,600,000". Without a currency it is taken as naira. */
const asPrice = (a: Amount) => { const p = readPrice(`${a.currency ?? "NGN"} ${a.value}`); return p ? writePrice(p) : a.text }

/** The price in the notes' words, sorted into currency, amount, "up to" and terms. Null if it is not clear. */
function sorted(copied: string, inside: Amount[]) {
  // "Three million naira, half upfront" is read with its amount in digits.
  const [first] = inside, digits = first && !/\d/.test(first.text) && copied.startsWith(first.text) ? `${first.currency ?? "NGN"} ${first.value}${copied.slice(first.text.length)}` : copied
  const price = readPrice(digits, "NGN")
  return price && !priceProblem(price) ? price : null
}

export function buildFill(r: Reading, sources: Source[], ctx: { today: string; salesperson: string; ours: string[] }): Fill {
  const notes = sources.map((s) => s.text).join("\n\n")
  const fill: Fill = { about: r.about_a_client_project, instructions: r.instructions_in_notes, fields: {}, left: {} }
  if (!fill.about) return fill
  // The timeline and price are printed for the client as they stand, so "after they pay" reads wrong.
  const wording = (value: string) => {
    const word = /\b(?:they|them|their|she|her|he|him|his)\b/i.exec(value)?.[0]
    return word ? [`“${word}” will be printed as it stands. Reword it for the client.`] : []
  }
  const put = (key: FieldKey, value: string, copied: boolean, { line = null, cut = false, extra = [] }: { line?: string | null; cut?: boolean; extra?: string[] } = {}) => {
    if (copied && value.length > MAX[key]) fill.left[key] = { why: "What your notes say is too long for this field. Type a shorter version.", options: [] }
    else fill.fields[key] = { value, copied, line: line && !same(line, value) ? line : null, cut, notes: extra }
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
    const words = /^good\b/i.test(r.call_date.trim()) ? null : findInNotes(r.call_date, notes)
    const date = words && readDate(words.text, ctx.today)
    if (date) put("date_of_call", date, false)
    else if (words) leave("date_of_call", `Your notes say “${words.text}”. Check the date.`)
  }

  const quoted = (quotes: string[]) => quotes.slice(0, 3).map((q) => findInNotes(q, notes))
  const time = quoted(r.timeline), price = quoted(r.price)
  const taken = [...time, ...price].flatMap((q) => q?.text ?? [])
  const from = (found: (Found | null)[]) => ({
    line: found.flatMap((q) => q ?? []).filter((q, i, all) => all.findIndex((o) => o.at === q.at) === i).map((q) => q.line).join(" … "),
    cut: found.some((q) => q && leavesOut(q, taken)),
  })
  if (!time.length) leave("proposed_timeline", NOT_THERE)
  else if (time.some((t) => !t)) leave("proposed_timeline", "Your notes mention a timeline, but it could not be copied word for word. Type it.")
  else put("proposed_timeline", time.map((t) => t!.text).join(", "), true, { ...from(time), extra: wording(time.map((t) => t!.text).join(", ")) })

  const amounts = amountsIn(notes)
  if (!price.length && !amounts.length) leave("estimated_pricing", NOT_THERE)
  else {
    const copied = price.length && price.every(Boolean) ? fromAmount(price.map((p) => p!.text).join(", ")) : ""
    const inside = amountsIn(copied)
    const p = sorted(copied, inside)
    // With loose words in front, such as "about ₦2m", the amount is only offered as a choice.
    const start = inside[0] ? copied.indexOf(inside[0].text) : -1
    const near = p ?? (start > 0 ? sorted(copied.slice(start), inside) : null)
    const others = amounts.filter((a) => !inside.some((i) => i.value === a.value))
    const options = [...new Set([...(near ? [writePrice(near)] : []), ...(near ? others : amounts).map(asPrice)])]
    // The two ends of a range are one price. An amount in the terms could be one that was only meant for us, so a person looks.
    const one = amounts.length <= 1 || Boolean(p?.upTo && !others.length && !amountsIn(p.terms).length)
    if (!inside.length && !p) leave("estimated_pricing", options.length ? "Your notes mention money, but not clearly the price. Choose or type it." : "Your notes mention a price, but it could not be copied word for word. Type it.", options)
    else if (!one) leave("estimated_pricing", `Your notes mention ${amounts.length} amounts. Choose the price for the client.`, options)
    else if (r.price_in_doubt) leave("estimated_pricing", `Your notes discuss a price but do not say it is the one to offer: “${from(price).line}”`, options)
    else if (!p) leave("estimated_pricing", `Your notes say “${copied.slice(0, 120)}”. Choose or type the price.`, options)
    else {
      const guessed = inside.every((i) => !i.currency) ? ["Your notes name no currency. Check that this is naira."] : []
      put("estimated_pricing", writePrice(p), true, { ...from(price), extra: [...guessed, ...wording(p.terms)] })
    }
  }

  for (const key of ["client_needs_summary", "project_scope", "goals_and_objectives", "recommended_services"] as const) {
    const value = cleanText(r[key]).replace(/\s*—\s*/g, ", ")
    if (!value) { leave(key, NOT_THERE); continue }
    const added = findUnsupported(value, [notes]).map((w) => `“${w.text}” is not in your notes. Check it.`)
    // Claude is told to keep the price out of these. What a problem costs the client may stay in their needs.
    const asked = price.flatMap((p) => (p ? amountsIn(p.text) : []))
    const money = figuresIn(value).filter((f) => f.money && (key !== "client_needs_summary" || asked.some((a) => a.value === f.value)))
    put(key, value, false, { extra: [...added, ...money.map((f) => `“${f.text}” is money. Take it out unless the client should read it here.`)] })
  }
  return fill
}
