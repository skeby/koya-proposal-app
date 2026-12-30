import { MAX_AMOUNT, amountOf } from "@/lib/proposal/price"

/** One step of the approval. No `from` is every proposal, and no `people` is anyone who can approve. */
export type Stage = { name: string; from: number | null; people: string[] | null }
/** The stages one proposal will go through, with everyone who can decide each one, and whether there are enough people. */
export type Plan = { version: number; enough: boolean; stages: { name: string; from: number | null; people: string[] }[] }

export const MAX_STAGES = 8
export const MAX_NAME = 40

export const naira = (n: number) => `₦${n.toLocaleString("en")}`
/** The stages a price in naira goes through. The database decides this for a proposal; this is for trying a price on the page. */
export const stagesAt = <S extends Pick<Stage, "from">>(stages: S[], price: number): S[] => stages.filter((s) => s.from === null || price >= s.from)

/** A price for a month or a year. The stages go by that one amount, which is worth knowing. */
export const isRecurring = (price: string) => /\b(?:(?:a|per|each|every) (?:day|week|month|quarter|year)|monthly|quarterly|yearly|annually)\b/i.test(price)

/** A stage as it is being typed: the amount is still text, and `limited` says that there should be one. */
export type DraftStage = { id: string; name: string; limited: boolean; from: string; people: string[] | null }
export type StageField = "name" | "from" | "people"

/** What is wrong with each stage, next to the field it is about. The database checks the same again, and whether there are enough people. */
export function stageProblems(stages: DraftStage[]): Partial<Record<StageField, string>>[] {
  return stages.map((s, i) => {
    const name = s.name.trim(), amount = amountOf(s.from), same = stages.findIndex((o) => o.name.trim().toLowerCase() === name.toLowerCase())
    return {
      ...(!name ? { name: "Give this stage a name." } : name.length > MAX_NAME ? { name: `Use up to ${MAX_NAME} characters.` } : same < i ? { name: `Stage ${same + 1} has this name too.` } : {}),
      ...(!s.limited ? {} : i === 0 ? { from: "The first stage has to cover every proposal, so that no price is left without an approver." }
        : amount === null ? { from: "Enter the amount this stage starts from." } : amount <= 0 ? { from: "Enter an amount above zero." } : amount > MAX_AMOUNT ? { from: "This amount is too large. Check the zeros." } : {}),
      ...(s.people && !s.people.length ? { people: "Choose at least one person." } : {}),
    }
  })
}

export const draftOf = (stages: Stage[]): DraftStage[] =>
  stages.map((s, i) => ({ id: `saved-${i}`, name: s.name, limited: s.from !== null, from: s.from === null ? "" : s.from.toLocaleString("en"), people: s.people }))
export const stagesOf = (draft: DraftStage[]): Stage[] =>
  draft.map((s) => ({ name: s.name.trim().replace(/\s+/g, " "), from: s.limited ? amountOf(s.from) : null, people: s.people }))
