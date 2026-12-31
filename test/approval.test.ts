import { describe, expect, it } from "vitest"
import { draftOf, hasEmptyAmount, isPerPart, stageProblems, stagesAt, stagesOf, whyStage, type DraftStage, type Stage } from "@/lib/approval"
import { wording } from "@/lib/notifications"
import { peopleInWords } from "@/lib/people"
import { approvedIn } from "@/lib/proposal/review"
import { anyOf } from "@/lib/proposal/status"
import type { Approval, NotificationKind } from "@/lib/types"

const draft = (some: Partial<DraftStage>): DraftStage => ({ id: "x", name: "Management", limited: true, from: "5,000,000", also: [], people: null, ...some })
const first = draft({ name: "Review", limited: false, from: "" })

describe("the stages an admin types", () => {
  it.each<[Partial<DraftStage>, string | undefined, RegExp | null]>([
    [{}, undefined, null], [{ limited: false, from: "" }, undefined, null], [{ people: [{ id: "a", name: "Ada" }] }, undefined, null],
    [{ name: "  " }, "name", /Give this stage a name/], [{ name: "x".repeat(41) }, "name", /up to 40/], [{ name: " review " }, "name", /Stage 1 has this name/],
    [{ from: "" }, "from", /Enter the amount/], [{ from: "." }, "from", /Enter the amount/], [{ from: "0" }, "from", /above zero/], [{ from: "999,999,999,999" }, "from", /too large/], [{ people: [] }, "people", /at least one person/],
    [{ also: [{ currency: "USD", amount: "3,000" }] }, undefined, null], [{ also: [{ currency: "USD", amount: "3,000" }, { currency: "GBP", amount: "" }] }, "from-GBP", /Enter the amount/], [{ also: [{ currency: "USD", amount: "0" }] }, "from-USD", /above zero/],
    [{ limited: false, also: [{ currency: "USD", amount: "" }] }, undefined, null],
  ])("%j", (some, field, why) => {
    const [, problem] = stageProblems([first, draft(some)])
    expect(Object.keys(problem)).toEqual(field ? [field] : [])
    if (field && why) expect(Object.values(problem)[0]).toMatch(why)
  })
  it("lets the first stage cover every price, whatever amount was typed for it before it was moved up", () => {
    const moved = [draft({}), { ...first, id: "y", limited: true, from: "" }]
    expect([stageProblems(moved)[0], stagesOf(moved)[0].from]).toEqual([{}, null])
    // Moved down again, its amount is back.
    expect(stagesOf([moved[1], moved[0]])[1].from).toBe(5_000_000)
  })
  it("come back the same after saving", () => {
    const stages: Stage[] = [{ name: "Review", from: null, people: null }, { name: "Management", from: 5_000_000, people: ["a", "b"] }, { name: "Last", from: 12_500.5, also: { USD: 3_000, XOF: 2_000_000.5 }, people: null }]
    const [a, b, c] = ["a", "b", "c"].map((id) => ({ id, name: id.toUpperCase() }))
    expect(stagesOf(draftOf(stages, [a, b, c]))).toEqual(stages)
    // The same people chosen in another order are not a change, and someone who can no longer approve is left out.
    expect(stagesOf([first, draft({ people: [b, a] })])[1].people).toEqual(["a", "b"])
    expect([draftOf(stages, [b])[1].people, draftOf(stages, [])[1].people, draftOf(stages, [b])[0].people]).toEqual([[b], [], null])
    // An amount that was typed and then switched off does not come along.
    expect(stagesOf([first, draft({ limited: false, name: " Two  words " })]).slice(1)).toEqual([{ name: "Two words", from: null, people: null }])
  })
  it("keeps the amounts in other currencies in one order, and drops them when the stage has no lowest price", () => {
    const also: DraftStage["also"] = [{ currency: "GHS", amount: "40,000" }, { currency: "USD", amount: "3,000" }, { currency: "EUR", amount: "" }]
    expect(JSON.stringify(stagesOf([first, draft({ also })])[1].also)).toBe('{"USD":3000,"GHS":40000}')
    expect([stagesOf([first, draft({ also, limited: false })])[1], stagesOf([draft({ also })])[0]].map((s) => "also" in s)).toEqual([false, false])
    // A box that is still empty is a change that is not saved, although nothing would be saved for it.
    expect([hasEmptyAmount([first, draft({ also })]), hasEmptyAmount([first, draft({ also: also.slice(0, 2) })]), hasEmptyAmount([draft({ also })])]).toEqual([true, false, false])
  })
  it("says why a proposal goes through a stage", () => {
    const stage = { from: 5_000_000, also: { USD: 3_000 } }
    for (const [price, why] of [
      ["₦5,000,000", "from ₦5,000,000"], ["₦4,000,000 to ₦6,000,000", "from ₦5,000,000"], ["$3,000, half upfront", "from $3,000"], ["£100", "for every pound price"], ["GHS 100", "for every Ghana cedi price"],
      ["₦4,900,000 plus ₦4,900,000 on delivery", "because of the payment terms"], ["$500, plus ₦900,000", "because of the payment terms"], ["₦6 million", "because the full amount is not clear"], ["To be agreed", "because the full amount is not clear"],
    ]) expect([price, whyStage(stage, price)]).toEqual([price, why])
    expect(whyStage({ from: null }, "$100")).toBeNull()
  })
  it("tries a price", () => {
    const names = (price: number) => stagesAt([{ name: "a", from: null }, { name: "b", from: 5 }, { name: "c", from: 20 }], price).map((s) => s.name).join("")
    expect([0, 4.99, 5, 20].map(names)).toEqual(["a", "a", "ab", "abc"])
    const other = [{ name: "a", from: null }, { name: "b", from: 5, also: { USD: 10 } }, { name: "c", from: 20 }]
    expect([9, 10].map((n) => stagesAt(other, n, "USD").map((s) => s.name).join(""))).toEqual(["ac", "abc"])
  })
})

describe("the people who can approve, in one line", () => {
  it("names up to three, and counts the rest from the whole list and not from one page of it", () => {
    const rows = ["Ada", "Femi", "Kemi", "Ngozi"].map((name) => ({ id: name, name }))
    expect([0, 1, 2, 3].map((n) => peopleInWords({ total: n, rows: rows.slice(0, n) }))).toEqual(["", "Ada", "Ada and Femi", "Ada, Femi and Kemi"])
    expect([peopleInWords({ total: 4, rows }), peopleInWords({ total: 63, rows })]).toEqual(["Ada, Femi and 2 others", "Ada, Femi and 61 others"])
  })
})

describe("what people are told", () => {
  const say = (kind: NotificationKind, note: string | null) => wording({ kind, note, company: "Adire", actor: "Tunde", proposal_id: "p" })
  it("names two and counts the rest, also when only the first few names are there", () => {
    expect([anyOf([]), anyOf(["Ada"]), anyOf(["Ada", "Femi", "Kemi"]), anyOf(["Ada", "Femi", "Kemi", "Ngozi"]), anyOf(["Ada", "Femi", "Kemi"], 34)]).toEqual(["", "Ada", "Ada, Femi or Kemi", "Ada, Femi or 2 others", "Ada, Femi or 32 others"])
  })
  it("names the stage only when there is more than one", () => {
    expect(say("submitted", null).body).toBe("Tunde sent this proposal for approval.")
    expect(say("submitted", "2 of 3, Management").body).toBe("Tunde sent this proposal for approval. You decide stage 2 of 3, Management.")
    expect(say("reminder", "2 of 3, Management").body).toBe("It has waited for you for more than a day. You decide stage 2 of 3, Management.")
    expect(say("stuck", null).title).toBe("Nobody can decide on Adire now")
  })
  it("knows a price for one month, branch or other part", () => {
    for (const p of ["₦200,000 a month", "₦200,000 per year", "₦50,000, monthly", "₦500,000 each for 20 branches", "₦500,000 per branch", "₦500,000, x 12", "₦500,000, ×12", "₦500,000, p.m."]) expect([p, isPerPart(p)]).toEqual([p, true])
    for (const p of ["₦200,000", "₦900,000, half upfront, one month after signing", "₦900,000, 50 per cent upfront", "₦900,000, by 5 p.m", "₦900,000, tax 12"]) expect([p, isPerPart(p)]).toEqual([p, false])
  })
  it("names everyone who approved one version, in order, and only one for older ones", () => {
    const a = (id: string, round: number | null, stage: number | null, decision = "approved") => ({ id, round, stage, decision }) as Approval
    const all = [a("4", 2, 2), a("3", 2, 1), a("2", 1, 2, "changes_requested"), a("1", 1, 1)]
    expect(approvedIn(all, all[0]).map((x) => x.id)).toEqual(["3", "4"])
    expect(approvedIn([a("9", null, null), ...all], a("9", null, null)).map((x) => x.id)).toEqual(["9"])
  })
})
