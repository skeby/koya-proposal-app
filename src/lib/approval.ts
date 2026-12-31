import type { Person } from "@/lib/people"
import { CURRENCIES, MAX_AMOUNT, amountOf, splitPrice, topOf, type Currency } from "@/lib/proposal/price"

/** Lowest prices in other currencies than naira. A currency that is not here has none, so all its prices count. */
export type Also = Partial<Record<Currency, number>>
/**
 * One step of the approval. `from` is the lowest price in naira, and none is every proposal, in any currency. Nothing is
 * converted: a rate that changes every day could change who has to approve. No `people` is anyone who can approve.
 */
export type Stage = { name: string; from: number | null; also?: Also; people: string[] | null }
/** The stages one proposal will go through, with the first three who can decide each one, how many there are, and whether there are enough people. */
export type Plan = { version: number; enough: boolean; stages: { name: string; from: number | null; also: Also; people: string[]; total: number }[] }

export const MAX_STAGES = 8
export const MAX_NAME = 40

const infoOf = (code: Currency) => CURRENCIES.find((c) => c.code === code)!
/** "₦5,000,000" or "GHS 40,000". */
export const money = (n: number, code: Currency = "NGN") => infoOf(code).mark + n.toLocaleString("en")
/** The currency inside a sentence: "US dollar", "pound". */
export const currencyName = (code: Currency) => infoOf(code).name.replace(/^(?:Naira|Pound|Euro|Rand)$/, (n) => n.toLowerCase())
/** The lowest price of a stage in one currency. Null is every price in it. */
export const limitOf = (s: Pick<Stage, "from" | "also">, code: Currency) => (s.from === null ? null : code === "NGN" ? s.from : s.also?.[code] ?? null)
/** The stages a price goes through. The database decides this for a proposal; this is for trying a price on the page. */
export const stagesAt = <S extends Pick<Stage, "from" | "also">>(stages: S[], price: number, code: Currency = "NGN"): S[] => stages.filter((s) => price >= (limitOf(s, code) ?? 0))

/** Why a proposal with this price goes through this stage, to stand behind the stage's name. Null for a stage that every proposal goes through. */
export function whyStage(s: Pick<Stage, "from" | "also">, price: string): string | null {
  if (s.from === null) return null
  const p = splitPrice(price), top = p && topOf(p), limit = p && limitOf(s, p.currency)
  if (!p || top === null) return "because the full amount is not clear"
  if (limit === null) return `for every ${currencyName(p.currency)} price`
  // Terms can add to the price, or bring in another currency. The database reads them, so a low amount here means that it did.
  return top !== null && limit !== null && top >= limit ? `from ${money(limit, p.currency)}` : "because of the payment terms"
}

/** A price for one part of the whole: a month, a branch, "x 12". The stages go by the amount as it is written, which is worth knowing. */
export const isPerPart = (price: string) =>
  /(?<!\p{L})(?:(?:a|an) (?:day|week|month|quarter|year)|per (?!cent)\p{L}+|each|every|weekly|monthly|quarterly|yearly|annually|p\.[am]\.|[x×] ?\d+)(?!\p{L})/iu.test(price)

/** A stage as it is being typed: the amount is still text, and `limited` says that there should be one. The first stage covers every price, whatever these two say. */
export type DraftStage = { id: string; name: string; limited: boolean; from: string; also: { currency: Currency; amount: string }[]; people: Person[] | null }
export type StageField = "name" | "from" | "people" | `from-${Currency}`

/** What is wrong with an amount that a stage starts from. */
const amountProblem = (box: string) => { const n = amountOf(box); return n === null ? "Enter the amount this stage starts from." : n <= 0 ? "Enter an amount above zero." : n > MAX_AMOUNT ? "This amount is too large. Check the zeros." : null }

/** What is wrong with each stage, next to the field it is about. The database checks the same again, and whether there are enough people. */
export function stageProblems(stages: DraftStage[]): Partial<Record<StageField, string>>[] {
  return stages.map((s, i) => {
    const name = s.name.trim(), limited = s.limited && i > 0, from = limited && amountProblem(s.from), same = stages.findIndex((o) => o.name.trim().toLowerCase() === name.toLowerCase())
    return {
      ...(!name ? { name: "Give this stage a name." } : name.length > MAX_NAME ? { name: `Use up to ${MAX_NAME} characters.` } : same < i ? { name: `Stage ${same + 1} has this name too.` } : {}),
      ...(from ? { from } : {}),
      ...Object.fromEntries((limited ? s.also : []).flatMap((a) => { const why = amountProblem(a.amount); return why ? [[`from-${a.currency}`, why]] : [] })),
      ...(s.people && !s.people.length ? { people: "Choose at least one person." } : {}),
    }
  })
}

/** `chosen`: the people in the saved stages who can still approve. Someone who no longer can is left out. */
export const draftOf = (stages: Stage[], chosen: Person[]): DraftStage[] =>
  stages.map((s, i) => ({ id: `saved-${i}`, name: s.name, limited: s.from !== null, from: s.from === null ? "" : s.from.toLocaleString("en"),
    also: CURRENCIES.flatMap(({ code }) => { const n = s.also?.[code]; return n === undefined ? [] : [{ currency: code, amount: n.toLocaleString("en") }] }), people: s.people && chosen.filter((p) => s.people!.includes(p.id)) }))
/** In one order, so that the same people or currencies chosen in another order are not a change. */
export const stagesOf = (draft: DraftStage[]): Stage[] =>
  draft.map((s, i) => {
    const limited = s.limited && i > 0
    const also = CURRENCIES.flatMap(({ code }) => { const n = limited ? amountOf(s.also.find((a) => a.currency === code)?.amount ?? "") : null; return n === null ? [] : [[code, n]] })
    return { name: s.name.trim().replace(/\s+/g, " "), from: limited ? amountOf(s.from) : null, ...(also.length ? { also: Object.fromEntries(also) as Also } : {}), people: s.people && s.people.map((p) => p.id).sort() }
  })
/** An amount box that was opened and is still empty. It is not saved, so the stages alone do not show it. */
export const hasEmptyAmount = (draft: DraftStage[]) => draft.some((s, i) => i > 0 && s.limited && (!s.from || s.also.some((a) => !a.amount)))
