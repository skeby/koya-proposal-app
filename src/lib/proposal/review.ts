import { findUnsupported, type Warning } from "./claims"
import { formatDate } from "./document"
import { SECTION_KEYS, type SectionKey } from "./fields"
import type { Intake, Material, SectionVersion } from "@/lib/types"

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
  const given = [...Object.values(intake), intake.date_of_call ? formatDate(intake.date_of_call) : "", ...materials.map((m) => m.content)]
  return SECTION_KEYS.map((key) => {
    const current = sections[key]
    if (!current) return { key, warnings: [], stale: false }
    return {
      key,
      warnings: findUnsupported(current.content, [...given, current.instruction ?? ""]),
      stale: current.inputs_hash !== inputsHash,
    }
  })
}

/** How many things a person must have looked at before asking for approval. */
export const countToCheck = (checks: SectionCheck[]) =>
  checks.reduce((n, c) => n + c.warnings.length + (c.stale ? 1 : 0), 0)
