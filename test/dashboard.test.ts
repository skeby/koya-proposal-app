import { describe, expect, it } from "vitest"
import { openFailure, stepOf, type StepRow } from "@/lib/dashboard"
import { can, onProposal, type Permission } from "@/lib/permissions"
import { anyOf } from "@/lib/proposal/status"
import type { Me, ProposalRow } from "@/lib/types"

const now = Date.now()
const at = (hoursAgo: number) => new Date(now - hoursAgo * 3_600_000).toISOString()
const delivery = (some: Partial<ProposalRow["delivery"]> = {}): ProposalRow["delivery"] => ({ outcome: null, error: null, last_attempt_at: null, pdf_path: "x.pdf", pdf_error: null, ...some })
const p = (some: Partial<StepRow>): StepRow => ({ id: "p1", owner_id: "tunde", owner: "Tunde Bakare", asked: [], waiting: false, status: "draft", company_name: "Palmgrove", client_name: "Amara", updated_at: at(1), submitted_at: null, returned_at: null,
  last_error: null, run_id: null, run_started_at: null, stage: null, stages: null, delivery: null, comment: null, ...some })
const error = { step: "ai", kind: "draft", message: "The AI is busy.", at: at(1) }

const person = (id: string, ...permissions: Permission[]) => ({ id, permissions }) as unknown as Me
const seller = person("tunde", "write_proposals")
const both = (id: string) => person(id, "write_proposals", "see_all_proposals", "approve_proposals")

// Which proposals these are is decided in the database, so test/db.test.ts covers that.
describe("what a person should do next, in words", () => {
  it("has one sentence and one page for each kind", () => {
    expect(stepOf("fix", p({ last_error: error }))).toMatchObject({ kind: "fix", own: true, text: "The AI is busy.", href: "/proposals/p1" })
    expect(stepOf("change", p({ returned_at: at(2), comment: "Shorter" }))).toMatchObject({ text: "The approver asked for changes: “Shorter”", at: at(2) })
    expect(stepOf("send", p({ status: "approved", delivery: delivery() }))).toMatchObject({ kind: "send", href: "/proposals/p1/email" })
    expect(stepOf("fix", p({ status: "approved", delivery: delivery({ pdf_path: null, pdf_error: "x" }) }))).toMatchObject({ action: "Create the PDF" })
    expect(stepOf("fix", p({ status: "delivery_failed", delivery: delivery({ outcome: "bounced" }) }))).toMatchObject({ text: "The client did not get the email." })
    expect(stepOf("decide", p({ status: "in_review", submitted_at: at(5) }))).toMatchObject({ kind: "decide", own: false, text: "From Tunde Bakare.", at: at(5) })
    expect(stepOf("other", p({ status: "delivery_failed", delivery: delivery({ outcome: "bounced" }) }))).toMatchObject({ kind: "fix", own: false, action: "Open", href: "/proposals/p1/email" })
  })
  it("names the stage if there is more than one", () => {
    expect(stepOf("decide", p({ status: "in_review", stage: 2, stages: [{ name: "Review", from: null, people: null }, { name: "Management", from: 5, people: null }] })).text).toBe("From Tunde Bakare. Stage 2 of 2, Management.")
  })
  it("does not call a sent proposal failed because of an old AI error", () => {
    expect(openFailure(p({ status: "sent", last_error: error, delivery: delivery({ outcome: "sent" }) }), now)).toBeNull()
  })
  it("counts a send as stuck only after it has gone quiet", () => {
    const sending = (seconds: number) => openFailure(p({ status: "sending", delivery: delivery({ outcome: "unknown", last_attempt_at: new Date(now - seconds * 1000).toISOString() }) }), now)
    expect(sending(20)).toBeNull()
    expect(sending(60)?.action).toBe("Finish sending")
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
