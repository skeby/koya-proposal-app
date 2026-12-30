import { describe, expect, it } from "vitest"
import { draftOf, isRecurring, stageProblems, stagesAt, stagesOf, type DraftStage, type Stage } from "@/lib/approval"
import { wording } from "@/lib/notifications"
import { approvedIn } from "@/lib/proposal/review"
import type { Approval, NotificationKind } from "@/lib/types"

const draft = (some: Partial<DraftStage>): DraftStage => ({ id: "x", name: "Management", limited: true, from: "5,000,000", people: null, ...some })
const first = draft({ name: "Review", limited: false, from: "" })

describe("the stages an admin types", () => {
  it.each<[Partial<DraftStage>, string | undefined, RegExp | null]>([
    [{}, undefined, null], [{ limited: false, from: "" }, undefined, null], [{ people: ["a"] }, undefined, null],
    [{ name: "  " }, "name", /Give this stage a name/], [{ name: "x".repeat(41) }, "name", /up to 40/], [{ name: " review " }, "name", /Stage 1 has this name/],
    [{ from: "" }, "from", /Enter the amount/], [{ from: "." }, "from", /Enter the amount/], [{ from: "0" }, "from", /above zero/], [{ from: "999,999,999,999" }, "from", /too large/], [{ people: [] }, "people", /at least one person/],
  ])("%j", (some, field, why) => {
    const [, problem] = stageProblems([first, draft(some)])
    expect(Object.keys(problem)).toEqual(field ? [field] : [])
    if (field && why) expect(Object.values(problem)[0]).toMatch(why)
  })
  it("wants the first stage to cover every price", () => expect(stageProblems([draft({})])[0].from).toMatch(/cover every proposal/))
  it("come back the same after saving", () => {
    const stages: Stage[] = [{ name: "Review", from: null, people: null }, { name: "Management", from: 5_000_000, people: ["a", "b"] }, { name: "Last", from: 12_500.5, people: null }]
    expect(stagesOf(draftOf(stages))).toEqual(stages)
    // An amount that was typed and then switched off does not come along.
    expect(stagesOf([draft({ limited: false, name: " Two  words " })])).toEqual([{ name: "Two words", from: null, people: null }])
  })
  it("tries a price", () => {
    const names = (price: number) => stagesAt([{ name: "a", from: null }, { name: "b", from: 5 }, { name: "c", from: 20 }], price).map((s) => s.name).join("")
    expect([0, 4.99, 5, 20].map(names)).toEqual(["a", "a", "ab", "abc"])
  })
})

describe("what people are told", () => {
  const say = (kind: NotificationKind, note: string | null) => wording({ kind, note, company: "Adire", actor: "Tunde", proposal_id: "p" })
  it("names the stage only when there is more than one", () => {
    expect(say("submitted", null).body).toBe("Tunde sent this proposal for approval.")
    expect(say("submitted", "2 of 3, Management").body).toBe("Tunde sent this proposal for approval. You decide stage 2 of 3, Management.")
    expect(say("reminder", "2 of 3, Management").body).toBe("It has waited for you for more than a day. You decide stage 2 of 3, Management.")
    expect(say("stuck", null).title).toBe("Nobody can decide on Adire now")
  })
  it("knows a price that comes back every month or year", () => {
    for (const p of ["₦200,000 a month", "₦200,000 per year", "₦50,000, monthly"]) expect([p, isRecurring(p)]).toEqual([p, true])
    for (const p of ["₦200,000", "₦900,000, half upfront, one month after signing", "₦1,000,000, a monthly report included"]) expect([p, isRecurring(p)]).toEqual([p, p.includes("monthly")])
  })
  it("names everyone who approved one version, in order, and only one for older ones", () => {
    const a = (id: string, round: number | null, stage: number | null, decision = "approved") => ({ id, round, stage, decision }) as Approval
    const all = [a("4", 2, 2), a("3", 2, 1), a("2", 1, 2, "changes_requested"), a("1", 1, 1)]
    expect(approvedIn(all, all[0]).map((x) => x.id)).toEqual(["3", "4"])
    expect(approvedIn([a("9", null, null), ...all], a("9", null, null)).map((x) => x.id)).toEqual(["9"])
  })
})
