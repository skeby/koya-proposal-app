import { findUnsupported, type Warning } from "./claims"
import { formatDate } from "./document"
import { SECTION_KEYS, type SectionKey } from "./fields"
import type { InputCheck, Intake, Material, Proposal, SectionVersion } from "@/lib/types"

export type SectionCheck = {
  key: SectionKey
  warnings: Warning[]
  /** The inputs changed after this section was written. */
  stale: boolean
}

export type CurrentSections = Partial<Record<SectionKey, SectionVersion>>

/** Checks every current section against what we were given. Runs on the server and in the editor. */
export function checkSections(
  intake: Intake, materials: Pick<Material, "content">[], sections: CurrentSections, inputsHash: string
): SectionCheck[] {
  const form = [...Object.values(intake), intake.date_of_call ? formatDate(intake.date_of_call) : ""]
  const notes = materials.map((m) => m.content)
  return SECTION_KEYS.map((key) => {
    const current = sections[key]
    if (!current) return { key, warnings: [], stale: false }
    return {
      key,
      warnings: findUnsupported(current.content, [...form, current.instruction ?? ""], notes),
      stale: current.inputs_hash !== inputsHash,
    }
  })
}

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

/** How many things a person must have looked at before asking for approval. The approver sees the same list. */
export const countToCheck = (checks: SectionCheck[], check: InputCheck | null) =>
  checks.reduce((n, c) => n + c.warnings.length + (c.stale ? 1 : 0), 0) + (check ? check.conflicts.length + (check.instructions_in_material ? 1 : 0) : 0)
