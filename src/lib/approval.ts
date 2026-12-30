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

/** A price for one part of the whole: a month, a branch, "x 12". The stages go by the amount as it is written, which is worth knowing. */
export const isPerPart = (price: string) =>
  /(?<!\p{L})(?:(?:a|an) (?:day|week|month|quarter|year)|per (?!cent)\p{L}+|each|every|weekly|monthly|quarterly|yearly|annually|p\.[am]\.|[x×] ?\d+)(?!\p{L})/iu.test(price)

/** A stage as it is being typed: the amount is still text, and `limited` says that there should be one. The first stage covers every price, whatever these two say. */
export type DraftStage = { id: string; name: string; limited: boolean; from: string; people: string[] | null }
export type StageField = "name" | "from" | "people"

/** What is wrong with each stage, next to the field it is about. The database checks the same again, and whether there are enough people. */
export function stageProblems(stages: DraftStage[]): Partial<Record<StageField, string>>[] {
  return stages.map((s, i) => {
    const name = s.name.trim(), amount = amountOf(s.from), same = stages.findIndex((o) => o.name.trim().toLowerCase() === name.toLowerCase())
    return {
      ...(!name ? { name: "Give this stage a name." } : name.length > MAX_NAME ? { name: `Use up to ${MAX_NAME} characters.` } : same < i ? { name: `Stage ${same + 1} has this name too.` } : {}),
      ...(!s.limited || i === 0 ? {} : amount === null ? { from: "Enter the amount this stage starts from." } : amount <= 0 ? { from: "Enter an amount above zero." } : amount > MAX_AMOUNT ? { from: "This amount is too large. Check the zeros." } : {}),
      ...(s.people && !s.people.length ? { people: "Choose at least one person." } : {}),
    }
  })
}

/** `people`: who can approve now. Someone who was chosen and no longer can is left out. */
export const draftOf = (stages: Stage[], people: string[]): DraftStage[] =>
  stages.map((s, i) => ({ id: `saved-${i}`, name: s.name, limited: s.from !== null, from: s.from === null ? "" : s.from.toLocaleString("en"), people: s.people?.filter((p) => people.includes(p)) ?? null }))
/** In one order, so that the same people chosen in another order are not a change. */
export const stagesOf = (draft: DraftStage[]): Stage[] =>
  draft.map((s, i) => ({ name: s.name.trim().replace(/\s+/g, " "), from: s.limited && i > 0 ? amountOf(s.from) : null, people: s.people && [...s.people].sort() }))
