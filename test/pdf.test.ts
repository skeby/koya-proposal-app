import { describe, expect, it } from "vitest"
import { readFileText } from "@/lib/materials"
import { renderPdf } from "@/lib/pdf/render"
import { cannotPrint } from "@/lib/pdf/letters"
import { buildDocument } from "@/lib/proposal/document"
import { EMPTY_INTAKE, FIELDS } from "@/lib/proposal/fields"

const intake = { ...EMPTY_INTAKE, ...Object.fromEntries(FIELDS.map((f) => [f.key, "Filled in"])), date_of_call: "2026-12-29", company_name: "Acme™ Ltd", estimated_pricing: "₦3,200,000" }
const sections = { introduction: "Made by Adéọlá © 2026 🎉 for you.", proposed_solution: "Every word here is read back.", deliverables: "- One", timeline: "Soon.", pricing: "All in.", next_steps: "Reply." }

describe("the PDF", () => {
  it("prints the signs that its font has, and leaves out only emoji", async () => {
    const text = await readFileText("proposal.pdf", new Uint8Array(await renderPdf(buildDocument({ intake, sections }))))
    for (const part of ["Proposal for Acme™ Ltd", "₦3,200,000", "Made by Adéọlá © 2026", "for you."]) expect(text).toContain(part)
    expect(text).not.toContain("🎉")
  })
  it("names the letters it cannot print, so nobody sends a PDF with holes in it", () => {
    expect(cannotPrint({ intake, sections })).toEqual([])
    expect(cannotPrint({ intake: { ...intake, client_name: "王小明" }, sections: { ...sections, timeline: "شكرا" } })).toEqual(["王小明", "شكرا"])
    expect(cannotPrint({ intake: { ...intake, client_name: "Жанна Ωmega" }, sections })).toEqual([])
  })
})
