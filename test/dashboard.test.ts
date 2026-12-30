import { describe, expect, it } from "vitest"
import { otherAddresses, savedClient } from "@/lib/clients"
import { byStage, openFailure, sentLately, stepFor } from "@/lib/dashboard"
import { can, onProposal, type Permission } from "@/lib/permissions"
import { anyOf, waitingFor } from "@/lib/proposal/status"
import type { Delivery, Me, ProposalRow } from "@/lib/types"

const now = Date.parse("2026-12-28T12:00:00Z")
const at = (hoursAgo: number) => new Date(now - hoursAgo * 3_600_000).toISOString()
const p = (some: Partial<ProposalRow>) => ({ id: "p1", asked: some.status === "in_review" ? ["ngozi", "ada", "tunde"] : [], stages: null, stage: null, owner_id: "tunde", company_name: "Palmgrove", status: "draft", updated_at: at(1), submitted_at: null, returned_at: null, last_error: null, run_id: null, ...some }) as ProposalRow
const d = (some: Partial<Delivery>) => ({ id: "d1", proposal_id: "p1", outcome: null, sent_at: null, delivered_at: null, pdf_path: "x.pdf", pdf_error: null, error: null, ...some }) as Delivery
const error = { step: "ai", kind: "draft", message: "The AI is busy.", at: at(1) }

const person = (id: string, ...permissions: Permission[]) => ({ id, permissions }) as unknown as Me
const seller = person("tunde", "write_proposals"), approver = person("ngozi", "see_all_proposals", "approve_proposals")
const both = (id: string) => person(id, "write_proposals", "see_all_proposals", "approve_proposals")

describe("what a person should do next", () => {
  it("gives a salesperson one step for each proposal that needs them", () => {
    const step = (proposal: Partial<ProposalRow>, delivery?: Partial<Delivery>) => stepFor(p(proposal), seller, delivery && d(delivery), { comment: "Shorter" }, now)
    expect(step({})).toBeNull()
    expect(step({ last_error: error })?.text).toBe("The AI is busy.")
    expect(step({ returned_at: at(2) })).toMatchObject({ kind: "change", text: "The approver asked for changes: “Shorter”", at: at(2) })
    expect(step({ status: "in_review" })).toBeNull()
    expect(step({ status: "approved" }, {})).toMatchObject({ kind: "send", href: "/proposals/p1/email" })
    expect(step({ status: "approved" }, { pdf_path: null, pdf_error: "x" })).toMatchObject({ kind: "fix", action: "Create the PDF" })
    expect(step({ status: "delivery_failed" }, { outcome: "bounced" })).toMatchObject({ kind: "fix", text: "The client did not get the email." })
    expect(step({ status: "sent" }, { outcome: "sent" })).toBeNull()
  })
  it("does not call a sent proposal failed because of an old AI error", () => {
    expect(openFailure(p({ status: "sent", last_error: error }), d({ outcome: "sent" }), now)).toBeNull()
  })
  it("counts a send as stuck only after it has gone quiet", () => {
    const sending = (seconds: number) => openFailure(p({ status: "sending" }), d({ outcome: "unknown", last_attempt_at: new Date(now - seconds * 1000).toISOString() }), now)
    expect(sending(20)).toBeNull()
    expect(sending(60)?.action).toBe("Finish sending")
  })
  it("gives an approver what is waiting and what has failed, and nothing else", () => {
    const step = (proposal: Partial<ProposalRow>, delivery?: Partial<Delivery>) => stepFor(p(proposal), approver, delivery && d(delivery), { owner: "Tunde Bakare" }, now)
    expect(step({ status: "in_review", submitted_at: at(5) })).toMatchObject({ kind: "decide", text: "From Tunde Bakare.", at: at(5) })
    expect(step({ status: "approved" }, {})).toBeNull()
    expect(step({ returned_at: at(1) })).toBeNull()
    expect(step({ status: "delivery_failed" }, { outcome: "bounced" })?.kind).toBe("fix")
  })
  it("gives someone who does both jobs the right one for each proposal", () => {
    const step = (me: Me, proposal: Partial<ProposalRow>, delivery?: Partial<Delivery>) => stepFor(p(proposal), me, delivery && d(delivery), {}, now)
    expect(step(both("tunde"), { status: "in_review" })).toBeNull()
    expect(step(both("ada"), { status: "in_review" })).toMatchObject({ kind: "decide", own: false })
    expect(step(both("tunde"), { status: "approved" }, {})).toMatchObject({ kind: "send", own: true })
    expect(step(both("ada"), { status: "approved" }, {})).toBeNull()
    expect([both("tunde"), both("ada"), seller, approver].map((me) => waitingFor(p({ status: "in_review" }), me))).toEqual([false, true, false, true])
    expect(waitingFor(p({ status: "approved" }), both("ada"))).toBe(false)
  })
  it("counts a proposal only for the person who was asked, and names the stage if there is more than one", () => {
    const waits = p({ status: "in_review", asked: ["ngozi"], stage: 2, stages: [{ name: "Review", from: null, people: null }, { name: "Management", from: 5, people: null }] })
    expect([approver, both("ada")].map((me) => [waitingFor(waits, me), stepFor(waits, me, undefined, { owner: "Tunde Bakare" }, now)?.text])).toEqual([[true, "From Tunde Bakare. Stage 2 of 2, Management."], [false, undefined]])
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

describe("saved clients", () => {
  const saved = [{ email: "amara@example.com", company_name: "Palmgrove" }, { email: "amara@example.com", company_name: "Lantern Books" }]
  it("needs the address and the company to match, whatever the capitals or spaces", () => {
    expect(savedClient(saved, { client_email: " Amara@Example.com ", company_name: "palmgrove " })).toBe(saved[0])
    expect(savedClient(saved, { client_email: "amara@example.com", company_name: "Adire House" })).toBeUndefined()
    expect(savedClient(saved, { client_email: "amara@exmaple.com", company_name: "Palmgrove" })).toBeUndefined()
  })
  it("finds the other addresses of a company, to catch a typing mistake", () => {
    expect(otherAddresses(saved, { client_email: "amara@exmaple.com", company_name: "PALMGROVE" })).toEqual(["amara@example.com"])
    expect(otherAddresses(saved, { client_email: "amara@example.com", company_name: "Palmgrove" })).toEqual([])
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
