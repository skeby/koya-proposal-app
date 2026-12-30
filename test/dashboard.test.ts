import { describe, expect, it } from "vitest"
import { everyDay, lagosDay, lasted, openFailure, stepOf, type StepRow } from "@/lib/dashboard"
import { inFull, mainCurrency, short, worthOf } from "@/lib/money"
import { can, onProposal, type Permission } from "@/lib/permissions"
import { amountLine } from "@/lib/proposal/price"
import { anyOf } from "@/lib/proposal/status"
import type { Me, ProposalRow } from "@/lib/types"

const now = Date.now()
const at = (hoursAgo: number) => new Date(now - hoursAgo * 3_600_000).toISOString()
const delivery = (some: Partial<ProposalRow["delivery"]> = {}): ProposalRow["delivery"] => ({ outcome: null, error: null, last_attempt_at: null, pdf_path: "x.pdf", pdf_error: null, ...some })
const p = (some: Partial<StepRow>): StepRow => ({ id: "p1", owner_id: "tunde", owner: "Tunde Bakare", asked: [], price: null, waiting: false, status: "draft", company_name: "Palmgrove", client_name: "Amara", updated_at: at(1), submitted_at: null, returned_at: null,
  last_error: null, run_id: null, run_started_at: null, stage: null, stages: null, delivery: null, comment: null, ...some })
const error = { step: "ai", kind: "draft", message: "The AI is busy.", at: at(1) }

const person = (id: string, ...permissions: Permission[]) => ({ id, permissions }) as unknown as Me
const seller = person("tunde", "write_proposals")
const both = (id: string) => person(id, "write_proposals", "see_all_proposals", "approve_proposals")

// Which proposals these are is decided in the database, so test/db.test.ts covers that.
describe("what a person should do next, in words", () => {
  it("has one sentence and one page for each kind", () => {
    expect(stepOf("fix", p({ last_error: error }))).toMatchObject({ kind: "fix", text: "The AI is busy.", href: "/proposals/p1" })
    expect(stepOf("change", p({ returned_at: at(2), comment: "Shorter" }))).toMatchObject({ text: "Changes requested: “Shorter”", at: at(2) })
    expect(stepOf("send", p({ status: "approved", delivery: delivery() }))).toMatchObject({ kind: "send", href: "/proposals/p1/email" })
    expect(stepOf("fix", p({ status: "approved", delivery: delivery({ pdf_path: null, pdf_error: "x" }) }))).toMatchObject({ text: "The PDF could not be created.", href: "/proposals/p1/email" })
    expect(stepOf("fix", p({ status: "delivery_failed", delivery: delivery({ outcome: "bounced" }) }))).toMatchObject({ text: "The client did not get the email." })
    expect(stepOf("decide", p({ status: "in_review", submitted_at: at(5) }))).toMatchObject({ kind: "decide", text: "From Tunde Bakare", at: at(5) })
    expect(stepOf("other", p({ status: "delivery_failed", delivery: delivery({ outcome: "bounced" }) }))).toMatchObject({ kind: "fix", href: "/proposals/p1/email" })
  })
  it("names the stage if there is more than one", () => {
    expect(stepOf("decide", p({ status: "in_review", stage: 2, stages: [{ name: "Review", from: null, people: null }, { name: "Management", from: 5, people: null }] })).text).toBe("From Tunde Bakare, stage 2 of 2, Management")
  })
  it("does not call a sent proposal failed because of an old AI error", () => {
    expect(openFailure(p({ status: "sent", last_error: error, delivery: delivery({ outcome: "sent" }) }), now)).toBeNull()
  })
  it("counts a send as stuck only after it has gone quiet", () => {
    const sending = (seconds: number) => openFailure(p({ status: "sending", delivery: delivery({ outcome: "unknown", last_attempt_at: new Date(now - seconds * 1000).toISOString() }) }), now)
    expect(sending(20)).toBeNull()
    expect(sending(60)?.text).toBe("The app stopped before it could save how the send ended.")
  })
  it("never makes someone both the owner and the approver", () => {
    expect(onProposal(both("tunde"), p({}))).toEqual({ mine: true, decides: false })
    expect(onProposal(both("ada"), p({}))).toEqual({ mine: false, decides: true })
    // Someone who may no longer write proposals still cannot approve their old ones.
    expect(onProposal(person("tunde", "approve_proposals", "see_all_proposals"), p({}))).toEqual({ mine: false, decides: false })
    expect(can(seller, "manage_clients")).toBe(false)
  })
})

describe("who can approve", () => {
  it("names up to three people, then counts the rest", () => {
    expect([[], ["Ngozi"], ["Ngozi", "Femi"], ["Ngozi", "Femi", "Kemi"], ["Ngozi", "Femi", "Kemi", "Sam"]].map(anyOf))
      .toEqual(["", "Ngozi", "Ngozi or Femi", "Ngozi, Femi or Kemi", "Ngozi, Femi or 2 others"])
  })
})

describe("the numbers on the dashboard", () => {
  const sum = (mark: string | null, n: number, amount: number | null) => ({ in: mark, n, sum: amount })
  it("shortens amounts without rounding them into something else", () => {
    expect([950, 9_999, 10_000, 12_000, 950_000, 999_940, 999_950, 1_250_000, 12_100_000, 999_999_999, 2_000_000_000].map((n) => short("₦", n)))
      .toEqual(["₦950", "₦9,999", "₦10k", "₦12k", "₦950k", "₦999.9k", "₦1m", "₦1.3m", "₦12.1m", "₦1bn", "₦2bn"])
    expect(short("GHS", 45_000)).toBe("GHS 45k")
  })
  it("never adds two currencies together", () => {
    const sums = [sum("₦", 2, 5_000_000), sum("$", 1, 12_000), sum("₦", 1, 300_000), sum(null, 2, null)]
    expect(mainCurrency(sums)).toBe("₦")
    expect(worthOf(sums, "₦")).toEqual({ big: { in: "₦", n: 3, sum: 5_300_000 }, others: "+ $12k", unpriced: 2 })
    expect(worthOf([...sums, sum("£", 1, 3_500)], "₦").others).toBe("+ $12k and £3,500")
    expect(worthOf([...sums, sum("$", 1, 3_000), sum("£", 1, 3_500), sum("€", 1, 90)], "₦").others).toBe("+ $15k and 2 more currencies")
    // A step with only dollars shows dollars, and not zero naira.
    expect(worthOf([sum("$", 1, 12_000)], "₦")).toEqual({ big: { in: "$", n: 1, sum: 12_000 }, others: "", unpriced: 0 })
    expect(worthOf([sum(null, 2, null)], "₦")).toEqual({ big: null, others: "", unpriced: 2 }); expect(mainCurrency([])).toBe("₦")
    expect(inFull([sum("$", 4, 4_000_000), sum("₦", 2, 59_900_000), sum(null, 1, null)], "₦")).toBe("₦59,900,000 and $4,000,000")
  })
  it("has all 30 days in Lagos, with today last", () => {
    // Half past midnight in Lagos is still the day before in London.
    const late = Date.parse("2026-12-30T23:30:00Z"), days = everyDay([{ day: "2026-12-31", ...sum("₦", 2, 5) }, { day: "2026-12-31", ...sum("$", 1, 7) }, { day: "2026-12-02", ...sum(null, 1, null) }], late)
    expect([days.length, days[0].day, days[29].day, lagosDay(late)]).toEqual([30, "2026-12-02", "2026-12-31", "2026-12-31"])
    expect([days[29].n, days[29].sums.length, days[0].n, days[5].n]).toEqual([3, 2, 1, 0])
  })
  it("says how long something took", () => {
    expect([20, 60, 660, 3_600, 6_000, 47_000, 86_400, 200_000, 2_000_000].map(lasted)).toEqual(["under 1 min", "1 min", "11 min", "1 h", "1 h 40 min", "13 h", "1 day", "2.3 days", "23 days"])
  })
  it("shows a price without its terms", () => {
    expect(["₦1,600,000, half upfront", "₦2,000,000 to ₦3,000,000", "$12,000 a month", "", "To be agreed"].map(amountLine)).toEqual(["₦1,600,000", "₦2,000,000 to ₦3,000,000", "$12,000", "", ""])
  })
})
