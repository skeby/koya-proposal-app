import { z } from "zod"
import { tidyPrice } from "./price"
import { refuse } from "./terms"

/** The 11 intake fields from Koya's form, in order. `gap` names what is missing in the proposal. */
export const FIELDS = [
  { key: "client_name", label: "Client name", max: 120, hint: "The person who will receive the proposal." },
  { key: "client_email", label: "Client email", max: 254, hint: "The proposal is sent here after approval." },
  { key: "company_name", label: "Company", max: 160, hint: "" },
  { key: "date_of_call", label: "Date of call", max: 10, hint: "" },
  { key: "salesperson_name", label: "Salesperson", max: 120, hint: "Shown on the proposal and in the email." },
  { key: "client_needs_summary", label: "What the client needs", max: 4000, hint: "The problem they want solved, in their words where you can." },
  { key: "project_scope", label: "Project scope", max: 4000, hint: "What will be built or delivered, and what is left out." },
  { key: "goals_and_objectives", label: "Goals", max: 3000, hint: "What the client wants to be true afterwards." },
  { key: "recommended_services", label: "Services or deliverables", max: 3000, hint: "One per line works well." },
  { key: "proposed_timeline", label: "Timeline", max: 600, hint: "Printed exactly as you type it." },
  { key: "estimated_pricing", label: "Price", max: 600, hint: "Leave “Up to” empty for a fixed price." },
] as const

export type FieldKey = (typeof FIELDS)[number]["key"]
export const FIELD_LABEL = Object.fromEntries(FIELDS.map((f) => [f.key, f.label])) as Record<FieldKey, string>

/** Claude cannot start without these. The rest can be marked "To confirm" in the draft. */
export const NEEDED_TO_WRITE: FieldKey[] = ["client_name", "client_email", "company_name", "client_needs_summary"]

export const SECTIONS = [
  { key: "introduction", title: "Introduction" },
  { key: "proposed_solution", title: "Proposed solution" },
  { key: "deliverables", title: "Deliverables" },
  { key: "timeline", title: "Timeline" },
  { key: "pricing", title: "Pricing" },
  { key: "next_steps", title: "Next steps" },
] as const

export type SectionKey = (typeof SECTIONS)[number]["key"]
export const SECTION_KEYS = SECTIONS.map((s) => s.key) as SectionKey[]
export const SECTION_TITLE = Object.fromEntries(SECTIONS.map((s) => [s.key, s.title])) as Record<SectionKey, string>

/** Which missing field leaves a gap in which section. */
export const SECTION_NEEDS: Partial<Record<SectionKey, FieldKey[]>> = {
  introduction: ["goals_and_objectives"],
  proposed_solution: ["project_scope"],
  deliverables: ["recommended_services"],
  timeline: ["proposed_timeline"],
  pricing: ["estimated_pricing"],
}

/** Characters nobody can see that come along with copied text. Some can make an address or a name read as another one. */
const INVISIBLE = /[\u0000\u00ad\u200b\u2060\ufeff\u202a-\u202e\u2066-\u2069]/g

/**
 * Text as it is stored: without invisible characters and half an emoji, which Postgres refuses, and with
 * accents in one form, so "Adéọlá" from two keyboards is the same name.
 */
export const cleanText = (s: string) =>
  s.toWellFormed().normalize("NFC").replace(INVISIBLE, "").replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{4,}/g, "\n\n\n").trim()

const text = (max: number, label: string) =>
  z.string().transform(cleanText).pipe(z.string().max(max, `${label} can be up to ${max.toLocaleString("en")} characters.`))

const oneLine = (max: number, label: string) =>
  z.string().transform((s) => cleanText(s).replace(/\s+/g, " "))
    .pipe(z.string().max(max, `${label} can be up to ${max} characters.`))

const byKey = Object.fromEntries(FIELDS.map((f) => [f.key, f])) as Record<FieldKey, (typeof FIELDS)[number]>
/** What can never be right is refused with its reason, next to the field and again on the server. */
const sound = (k: FieldKey) => (value: string, ctx: z.RefinementCtx) => {
  const reason = refuse(k, value)
  if (reason) ctx.addIssue({ code: "custom", message: reason })
}
const line = (k: FieldKey) => oneLine(byKey[k].max, byKey[k].label)
const area = (k: FieldKey) => text(byKey[k].max, byKey[k].label).superRefine(sound(k))

/** One whole address and nothing around it: no comma from a list, no "<...>", no full stop at the end. */
export const EMAIL = /^[^\s@<>()[\]\\,;:"\p{C}]+@(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+[\p{L}\p{N}-]*[\p{L}]$/u

/** A day that exists, as yyyy-mm-dd. JavaScript would turn 31 February into 3 March. */
const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).toJSON()?.slice(0, 10) === d

/** Client name, email and company are required to save. Everything else can wait. */
export const intakeSchema = z.object({
  client_name: line("client_name").pipe(z.string().min(1, "Enter the client's name.").superRefine(sound("client_name"))),
  client_email: line("client_email").pipe(
    z.string().min(1, "Enter the client's email.").regex(EMAIL, "Enter a full email address, such as ada@example.com.").superRefine(sound("client_email"))
  ),
  company_name: line("company_name").pipe(z.string().min(1, "Enter the company name.").superRefine(sound("company_name"))),
  date_of_call: line("date_of_call").pipe(z.string().refine((d) => d === "" || isDate(d), "Choose a date.").superRefine(sound("date_of_call"))),
  salesperson_name: line("salesperson_name").superRefine(sound("salesperson_name")),
  client_needs_summary: area("client_needs_summary"),
  project_scope: area("project_scope"),
  goals_and_objectives: area("goals_and_objectives"),
  recommended_services: area("recommended_services"),
  proposed_timeline: area("proposed_timeline"),
  // One line in a fixed form, whatever arrives, so the amount in it can always be read.
  estimated_pricing: z.string().transform((s) => tidyPrice(cleanText(s))).pipe(text(byKey.estimated_pricing.max, "Price")).superRefine(sound("estimated_pricing")),
})

export const EMPTY_INTAKE = Object.fromEntries(FIELDS.map((f) => [f.key, ""])) as Record<FieldKey, string>

export const isBlank = (v: string | undefined | null) => !v || v.trim() === ""

/** Claude sees the form's field names. People should read "price", not "estimated_pricing". */
export const plainWords = (text: string): string =>
  FIELDS.reduce((s, f) => (f.key.includes("_") ? s.replaceAll(f.key, f.label.toLowerCase()) : s), text)
