import "server-only"
import { z } from "zod"
import { cleanText, plainWords, SECTION_KEYS, type SectionKey } from "@/lib/proposal/fields"
import { onlyMissing } from "@/lib/proposal/review"
import type { InputCheck, Intake, Material, Sections } from "@/lib/types"
import { askClaude, CHECKER, ClaudeError, forProposal, WRITER } from "./client"
import { checkPrompt, draftPrompt, sectionPrompt } from "./prompts"

type Who = { actor: string; proposal: string }
type Given = { intake: Intake; materials: Pick<Material, "name" | "content">[] }

const tidy = (s: string) => cleanText(s).replace(/\s*—\s*/g, ", ")

/** The answer format is fixed, but its content is still checked before it is saved. */
function readSections(raw: unknown, keys: readonly SectionKey[]): Sections {
  const parsed = z.object(Object.fromEntries(keys.map((k) => [k, z.string()]))).safeParse(raw)
  if (!parsed.success) throw new ClaudeError("Claude's answer was missing a section, so nothing was saved. Try again.", parsed.error.message)
  const out: Sections = {}
  for (const key of keys) {
    const value = tidy((parsed.data as Record<string, string>)[key])
    if (value.length < 20) throw new ClaudeError("Claude left a section empty, so nothing was saved. Try again.", `short section: ${key}`)
    if (value.length > 12_000) throw new ClaudeError("Claude's answer was far too long, so nothing was saved. Try again.", `long section: ${key}`)
    out[key] = value
  }
  return out
}

export async function writeDraft(who: Who, given: Given): Promise<Sections> {
  const raw = await askClaude({ ...draftPrompt(given), purpose: "draft", model: WRITER, maxTokens: 12_000, record: forProposal(who, "draft", WRITER) })
  return readSections(raw, SECTION_KEYS)
}

export async function rewriteSection(
  who: Who, given: Given & { sections: Sections; section: SectionKey; instruction: string }
): Promise<Sections> {
  const purpose = `section:${given.section}`
  const raw = await askClaude({ ...sectionPrompt(given), purpose, model: WRITER, maxTokens: 6_000, record: forProposal(who, purpose, WRITER) })
  return readSections(raw, [given.section])
}

/** For when Claude finds the notes too thin but does not say what to ask. */
const BASIC_QUESTIONS = [
  { field: "client_needs_summary", question: "What problem should this solve, and who has it?" },
  { field: "project_scope", question: "What has to be included, and what is out of scope?" },
  { field: "goals_and_objectives", question: "How will you know it worked?" },
]

const checkShape = z.object({
  enough_detail: z.boolean(),
  questions: z.array(z.object({ field: z.string(), question: z.string() })),
  conflicts: z.array(z.object({ topic: z.string(), form_says: z.string(), material_says: z.string(), both_can_be_true: z.boolean() })),
  instructions_in_material: z.boolean(),
})

export async function checkInputs(who: Who, given: Given): Promise<Omit<InputCheck, "inputs_hash" | "at">> {
  const raw = await askClaude({ ...checkPrompt(given), purpose: "input_check", model: CHECKER, maxTokens: 1_500, record: forProposal(who, "input_check", CHECKER) })
  const parsed = checkShape.safeParse(raw)
  if (!parsed.success) throw new ClaudeError("The input check gave an unusable answer.", parsed.error.message)
  const c = parsed.data
  return {
    enough_detail: c.enough_detail,
    questions: (c.enough_detail || c.questions.length ? c.questions : BASIC_QUESTIONS)
      .slice(0, 5).map((q) => ({ field: q.field, question: plainWords(tidy(q.question)).slice(0, 300) })),
    conflicts: given.materials.length
      ? c.conflicts.filter((x) => !x.both_can_be_true && !onlyMissing(x)).slice(0, 5).map((x) => ({
          topic: plainWords(tidy(x.topic)).slice(0, 80), form_says: /\bnull\b/.test(x.form_says) ? "nothing" : plainWords(tidy(x.form_says)).slice(0, 200), material_says: tidy(x.material_says).slice(0, 200),
        }))
      : [],
    instructions_in_material: given.materials.length > 0 && c.instructions_in_material,
  }
}
