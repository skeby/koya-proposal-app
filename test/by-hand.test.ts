import { describe, expect, it } from "vitest"
import { sectionsFromForm } from "@/lib/proposal/by-hand"
import { buildDocument } from "@/lib/proposal/document"
import { EMPTY_INTAKE, SECTION_KEYS } from "@/lib/proposal/fields"
import { checkSections, neverGenerated, pointsToCheck, straightFromForm, type CurrentSections } from "@/lib/proposal/review"
import { fromEditor, toEditor } from "@/lib/proposal/rich"
import type { Intake, SectionVersion } from "@/lib/types"

const form: Intake = {
  ...EMPTY_INTAKE, client_name: "Bola Adeniyi", client_email: "bola@example.com", company_name: "Brookside", date_of_call: "2027-01-01", salesperson_name: "Tunde",
  client_needs_summary: "Staff write every order on paper.\n\n# About 10 tickets a week go missing.", project_scope: "One page for orders.\nNo online payments.", goals_and_objectives: "No lost tickets by April.",
  recommended_services: "Order page\n- WhatsApp message\n2. Training for 6 staff", proposed_timeline: "4 weeks from signing", estimated_pricing: "₦1,600,000, half upfront",
}
const versions = (intake: Intake, source: SectionVersion["source"] = "form") => Object.fromEntries(Object.entries(sectionsFromForm(intake)).map(([section, content]) =>
  [section, { id: section, section, version: 1, content, author_kind: "person", author_id: "a", source, instruction: null, inputs_hash: "h", inputs: null, created_at: "" }])) as CurrentSections
const points = (intake: Intake, sections: CurrentSections) =>
  pointsToCheck({ intake, input_check: null, inputs_hash: "h" }, sections, checkSections(intake, [], sections, "h"), [], [])

describe("a proposal from the form, without the AI", () => {
  it("has the form's own words in the section they belong to", () => {
    const made = sectionsFromForm(form)
    expect(Object.keys(made).sort()).toEqual([...SECTION_KEYS].sort())
    expect(made.introduction).toContain("Staff write every order on paper.\n\nAbout 10 tickets a week go missing.")
    expect(made.introduction).toContain("No lost tickets by April.")
    expect(made.proposed_solution).toBe("### Project scope\nOne page for orders.\n\nNo online payments.")
    expect(made.deliverables).toContain("- Order page\n- WhatsApp message\n- Training for 6 staff")
  })
  it("leaves the price and the timeline to the form, so they are never there twice", () => {
    const made = sectionsFromForm(form), doc = buildDocument({ intake: form, sections: made })
    expect(made.pricing + made.timeline).not.toMatch(/\d/)
    for (const key of ["timeline", "pricing"]) expect(doc.sections.find((s) => s.key === key)!.blocks.filter((b) => b.type === "fact")).toHaveLength(1)
  })
  it("says nothing about a field that is empty, and never leaves a section empty", () => {
    const made = sectionsFromForm({ ...EMPTY_INTAKE, client_needs_summary: "They need an app." })
    expect(Object.values(made).every((text) => text.trim().length > 10)).toBe(true)
    expect(made.introduction).not.toContain("achieve")
    expect(made.pricing).toContain("We will confirm the price")
  })
  it("raises no warning with its standard sentences, and looks the same after the editor", () => {
    expect(checkSections(form, [], versions(form), "h").flatMap((c) => c.warnings)).toEqual([])
    for (const text of Object.values(sectionsFromForm(form))) expect(fromEditor(toEditor(text))).toBe(text)
  })
  it("is a point to check until someone edits it", () => {
    const sections = versions(form)
    expect(straightFromForm(sections)).toEqual(["introduction", "proposed_solution", "deliverables"])
    expect(points(form, sections)).toEqual(["Introduction, Proposed solution and Deliverables: taken straight from the form and not edited yet. Read it the way the client will."])
    expect(points(form, versions(form, "edit"))).toEqual([])
  })
  it("can be generated as a whole until someone did that, also after one section was rewritten", () => {
    expect(neverGenerated([{ source: "form" }, { source: "regenerate" }, { source: "edit" }])).toBe(true)
    expect(neverGenerated([{ source: "form" }, { source: "draft" }])).toBe(false)
    expect(neverGenerated([{ source: "draft" }, { source: "edit" }])).toBe(false)
    expect(neverGenerated([])).toBe(false)
  })
})
