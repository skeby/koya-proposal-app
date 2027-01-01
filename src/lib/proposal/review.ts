import { findUnsupported, type Warning } from "./claims"
import { formatDate } from "./document"
import { FIELD_LABEL, SECTION_KEYS, SECTION_TITLE, type FieldKey, type SectionKey } from "./fields"
import { oldNamesIn } from "./names"
import { tidyPrice } from "./price"
import { sourceOf } from "./quote"
import { odd } from "./terms"
import { cannotPrint } from "@/lib/pdf/letters"
import type { Approval, Intake, Material, OldName, Proposal, Sections, SectionVersion } from "@/lib/types"

export type SectionCheck = {
  key: SectionKey
  /** Figures, promises and old names in the text. */
  warnings: Warning[]
  /** Something unusual in the price or timeline that is printed in this section. It is changed in Inputs. */
  terms: (Warning & { field: FieldKey })[]
  /** What changed in the form or the files since this was written, in words. */
  changed: string[]
}

export type CurrentSections = Partial<Record<SectionKey, SectionVersion>>
export const sectionText = (sections: CurrentSections): Sections =>
  Object.fromEntries(Object.entries(sections).map(([k, v]) => [k, v!.content]))

/** Which parts of the form each section is about, going by what the AI is told to write there. Names are kept up to date by code. */
const ABOUT: Record<SectionKey, FieldKey[]> = {
  introduction: ["client_needs_summary", "goals_and_objectives"],
  proposed_solution: ["client_needs_summary", "project_scope", "goals_and_objectives", "recommended_services"],
  deliverables: ["project_scope", "recommended_services"],
  timeline: ["project_scope", "proposed_timeline"],
  pricing: ["project_scope", "recommended_services", "estimated_pricing"],
  next_steps: [],
}
/** Short enough for the line under a section's title. */
const SHORT: Partial<Record<FieldKey, string>> = {
  client_needs_summary: "client needs", goals_and_objectives: "goals", project_scope: "scope", recommended_services: "services", proposed_timeline: "timeline", estimated_pricing: "price",
}
const PRINTED: Partial<Record<SectionKey, FieldKey>> = { timeline: "proposed_timeline", pricing: "estimated_pricing" }
const fileList = (materials: { id?: string }[]) => materials.map((m) => m.id).sort().join(",")

function changedSince(key: SectionKey, version: SectionVersion, intake: Intake, materials: { id?: string }[], inputsHash: string): string[] {
  const was = version.inputs
  // For text from before the form was kept with it, only whether something changed is known.
  if (!was) return version.inputs_hash === inputsHash ? [] : ["inputs"]
  // "N2.4m" saved again as "₦2,400,000" is the same price.
  const same = (f: FieldKey) => (was[f] ?? "") === intake[f] || (f === "estimated_pricing" && tidyPrice(was[f] ?? "") === tidyPrice(intake[f]))
  const fields = ABOUT[key].filter((f) => !same(f)).map((f) => SHORT[f] ?? FIELD_LABEL[f].toLowerCase())
  return key !== "next_steps" && was.material !== undefined && was.material !== fileList(materials) ? [...fields, "supporting material"] : fields
}

/** Every name the form has had, so one that comes back later, from the notes or from text typed before the change, is still seen. */
function leftOver(current: SectionVersion, intake: Intake, oldNames: OldName[]): Warning[] {
  const found = [current.inputs ?? {}, ...oldNames.map((o) => ({ [o.field]: o.was }))].flatMap((was) => oldNamesIn(current.content, was, intake))
  return [...new Map(found.map((w) => [w.text, w])).values()]
}

/** Checks every current section against what we were given. Runs on the server and in the editor. */
export function checkSections(
  intake: Intake, materials: (Pick<Material, "content"> & { id?: string })[], sections: CurrentSections, inputsHash: string, oldNames: OldName[] = []
): SectionCheck[] {
  const form = [...Object.values(intake), intake.date_of_call ? formatDate(intake.date_of_call) : ""]
  const notes = materials.map((m) => m.content)
  return SECTION_KEYS.map((key) => {
    const field = PRINTED[key], strange = field && odd(field, intake[field])
    const terms = field && strange ? [{ field, text: intake[field].trim(), reason: strange }] : []
    const current = sections[key]
    if (!current) return { key, warnings: [], terms, changed: [] }
    return {
      key, terms,
      warnings: [
        ...leftOver(current, intake, oldNames),
        ...findUnsupported(current.content, form, notes, current.instruction ?? ""),
      ],
      changed: changedSince(key, current, intake, materials, inputsHash),
    }
  })
}

/** "Scope and price changed after Deliverables and Pricing were written", one line for each set of changes. */
export function changesInWords(checks: Pick<SectionCheck, "key" | "changed">[]): { what: string; sections: SectionKey[] }[] {
  const groups = new Map<string, SectionKey[]>()
  for (const c of checks) for (const what of c.changed) groups.set(what, [...(groups.get(what) ?? []), c.key])
  return [...groups].map(([what, sections]) => ({ what, sections }))
}
/** Everyone who approved the version that this approval belongs to, in the order of the stages. */
export const approvedIn = (approvals: Approval[], last: Approval): Approval[] =>
  last.round === null ? [last] : approvals.filter((a) => a.round === last.round && a.decision === "approved").sort((a, b) => (a.stage ?? 0) - (b.stage ?? 0))
export const inWords = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`)
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
export const changeLine = ({ what, sections }: { what: string; sections: SectionKey[] }) =>
  `${what === "inputs" ? "The inputs" : capital(what)} changed after ${inWords(sections.map((s) => SECTION_TITLE[s]))} ${sections.length > 1 ? "were" : "was"} written.`

/**
 * True if what Claude calls a disagreement is only something one side leaves out, such as "the form does
 * not mention the number of rooms". Both sides have to say something, and it has to differ. A side that
 * says something is not included is different: that is part of the scope, so it stays.
 */
export const onlyMissing = (c: { form_says: string; material_says: string }) =>
  [c.form_says, c.material_says].some((s) =>
    /\b(?:(?:do|does|did|is|are|was|were)(?: not|n[’']t)|not) (?:\w+ )?(?:mention(?:ed|s)?|list(?:ed|s)?|stated?|specif(?:y|ied)|given|say|said)\b|\bno (?:[\w-]+ ){0,4}(?:given|mentioned|stated|listed|specified)\b|\bnot in the (?:form|recommended services|services|scope|material|notes)\b/i.test(s))

/** The input check, if it was made on the inputs as they are now. */
export const currentCheck = (p: Pick<Proposal, "input_check" | "inputs_hash">) =>
  p.input_check?.inputs_hash === p.inputs_hash ? p.input_check : null

/** Everything in the form that looks unusual, wherever it is printed. */
export const oddInputs = (intake: Intake): (Warning & { field: FieldKey })[] =>
  (Object.keys(FIELD_LABEL) as FieldKey[]).flatMap((field) => {
    const reason = odd(field, intake[field])
    return reason ? [{ field, text: field === "date_of_call" ? formatDate(intake[field]) : intake[field].trim().slice(0, 80), reason }] : []
  })

/** Started by hand and never generated as a whole, so the page goes on offering that, also after one section was rewritten. */
export const neverGenerated = (versions: Pick<SectionVersion, "source">[]) =>
  versions.some((v) => v.source === "form") && !versions.some((v) => v.source === "draft")

/** Sections that still hold the words of the form, which nobody wrote for the client. The other three start with Koya's standard text. */
export const straightFromForm = (sections: CurrentSections): SectionKey[] =>
  (["introduction", "proposed_solution", "deliverables"] as const).filter((key) => sections[key]?.source === "form")

/** Everything a person must have looked at before asking for approval, one line each. The approver sees the same list. `addresses` comes from addressesInNotes. */
export function pointsToCheck(p: Pick<Proposal, "intake" | "input_check" | "inputs_hash">, sections: CurrentSections, checks: SectionCheck[], addresses: string[], materials: Pick<Material, "id" | "name" | "content">[]): string[] {
  const check = currentCheck(p), raw = straightFromForm(sections)
  return [
    ...(raw.length ? [`${inWords(raw.map((key) => SECTION_TITLE[key]))}: taken straight from the form and not edited yet. Read it the way the client will.`] : []),
    ...(addresses.length ? [`Client email: the form says ${p.intake.client_email}, the notes say ${addresses.join(", ")}. A wrong address sends the proposal to someone else.`] : []),
    ...oddInputs(p.intake).map((o) => `${FIELD_LABEL[o.field]}: “${o.text}”. ${o.reason}`),
    ...checks.flatMap((c) => c.warnings.map((w) => `${SECTION_TITLE[c.key]}: “${w.text}”. ${w.reason}`)),
    ...changesInWords(checks).map(changeLine),
    ...(check?.conflicts ?? []).map((c) => `${c.topic}: the form says “${c.form_says}”, and ${sourceOf(c.material_says, materials)?.name ?? "the material"} says “${c.material_says}”.`),
    ...(check?.instructions_in_material ? ["Some of the text looks like instructions, not notes. It was ignored."] : []),
    ...cannotPrint({ intake: p.intake, sections: sectionText(sections) }).map((words) => `The PDF cannot print “${words}”, so it would have a gap there. The web page shows it.`),
  ]
}
