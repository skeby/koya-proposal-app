import { describe, expect, it } from "vitest"
import { byStage, openFailure, sentLately, stepFor } from "@/lib/dashboard"
import type { Delivery, Proposal } from "@/lib/types"

const now = Date.parse("2026-12-28T12:00:00Z")
const at = (hoursAgo: number) => new Date(now - hoursAgo * 3_600_000).toISOString()
const p = (some: Partial<Proposal>) => ({ id: "p1", company_name: "Palmgrove", status: "draft", updated_at: at(1), submitted_at: null, returned_at: null, last_error: null, run_id: null, ...some }) as Proposal
const d = (some: Partial<Delivery>) => ({ id: "d1", proposal_id: "p1", outcome: null, sent_at: null, delivered_at: null, pdf_path: "x.pdf", pdf_error: null, error: null, ...some }) as Delivery
const error = { step: "claude", kind: "draft", message: "Claude is busy.", at: at(1) }

describe("what a person should do next", () => {
  it("gives a salesperson one step for each proposal that needs them", () => {
    const step = (proposal: Partial<Proposal>, delivery?: Partial<Delivery>) => stepFor(p(proposal), "salesperson", delivery && d(delivery), { comment: "Shorter" }, now)
    expect(step({})).toBeNull()
    expect(step({ last_error: error })?.text).toBe("Claude is busy.")
    expect(step({ returned_at: at(2) })).toMatchObject({ kind: "change", text: "The approver asked for changes: “Shorter”", at: at(2) })
    expect(step({ status: "in_review" })).toBeNull()
    expect(step({ status: "approved" }, {})).toMatchObject({ kind: "send", href: "/proposals/p1/email" })
    expect(step({ status: "approved" }, { pdf_path: null, pdf_error: "x" })).toMatchObject({ kind: "fix", action: "Create the PDF" })
    expect(step({ status: "delivery_failed" }, { outcome: "bounced" })).toMatchObject({ kind: "fix", text: "The client did not get the email." })
    expect(step({ status: "sent" }, { outcome: "sent" })).toBeNull()
  })
  it("does not call a sent proposal failed because of an old Claude error", () => {
    expect(openFailure(p({ status: "sent", last_error: error }), d({ outcome: "sent" }), now)).toBeNull()
  })
  it("counts a send as stuck only after it has gone quiet", () => {
    const sending = (seconds: number) => openFailure(p({ status: "sending" }), d({ outcome: "unknown", last_attempt_at: new Date(now - seconds * 1000).toISOString() }), now)
    expect(sending(20)).toBeNull()
    expect(sending(60)?.action).toBe("Finish sending")
  })
  it("gives an approver what is waiting and what has failed, and nothing else", () => {
    const step = (proposal: Partial<Proposal>, delivery?: Partial<Delivery>) => stepFor(p(proposal), "approver", delivery && d(delivery), { owner: "Tunde Bakare" }, now)
    expect(step({ status: "in_review", submitted_at: at(5) })).toMatchObject({ kind: "decide", text: "From Tunde Bakare.", at: at(5) })
    expect(step({ status: "approved" }, {})).toBeNull()
    expect(step({ returned_at: at(1) })).toBeNull()
    expect(step({ status: "delivery_failed" }, { outcome: "bounced" })?.kind).toBe("fix")
  })
})

describe("the counts", () => {
  it("counts a proposal once however often it was sent, and not a bounce or an old send", () => {
    expect(sentLately([
      d({ outcome: "sent", sent_at: at(1), delivered_at: at(1) }), d({ outcome: "sent", sent_at: at(9) }),
      d({ proposal_id: "p2", outcome: "bounced", sent_at: at(3) }), d({ proposal_id: "p3", outcome: "sent", sent_at: at(31 * 24), delivered_at: at(31 * 24) }),
      d({ proposal_id: "p4", outcome: "sent", sent_at: at(2) }),
    ], now)).toEqual({ sent: 2, delivered: 1 })
  })
  it("adds up to every proposal, and lists Sending only when something is there", () => {
    const stages = byStage([p({}), p({ status: "sent" }), p({ status: "sent" })])
    expect(stages.map((s) => s.status)).toEqual(["draft", "in_review", "approved", "sent", "delivery_failed"])
    expect(byStage([p({ status: "sending" })]).find((s) => s.status === "sending")?.count).toBe(1)
    expect(stages.reduce((n, s) => n + s.count, 0)).toBe(3)
  })
})
