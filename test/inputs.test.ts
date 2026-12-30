import { describe, expect, it, vi } from "vitest"
import { findUnsupported } from "@/lib/proposal/claims"
import { EMPTY_INTAKE, intakeSchema } from "@/lib/proposal/fields"
import { oldNamesIn, renameIn } from "@/lib/proposal/names"
import { changeLine, changesInWords, checkSections, pointsToCheck, type CurrentSections } from "@/lib/proposal/review"
import { odd, refuse } from "@/lib/proposal/terms"
import type { Intake } from "@/lib/types"

const names = (company_name: string, client_name = "Ada Obi", salesperson_name = "Tunde Bakare") => ({ company_name, client_name, salesperson_name })

describe("a name that changes in the form", () => {
  const change = (text: string, was: string, now: string) => renameIn(text, names(was), names(now))
  it("changes in the text too, also as a possessive and without Ltd", () => {
    expect(change("A booking system for QA Edge Case Ltd. QA Edge Case's team and **QA Edge Case Ltd** agree.", "QA Edge Case Ltd", "Renamed Co"))
      .toBe("A booking system for Renamed Co. Renamed Co's team and **Renamed Co** agree.")
    expect(change("We thank Lantern Books. (Lantern Books) and Lantern\nBooks", "Lantern Books", "Beacon $1 Stores")).toBe("We thank Beacon $1 Stores. (Beacon $1 Stores) and Beacon $1 Stores")
  })
  it("leaves longer names, addresses and other words alone", () => {
    const text = "Kora Pay, Kora 360, kora.com, www.Kora.com, team@Kora.com and Korapay stay. Kora does not."
    expect(change(text, "Kora", "Zenith Clinics")).toBe(text.replace("Kora does", "Zenith Clinics does"))
    expect(change("You have access to the Access portal, and Access Bank.", "Access", "Entry Ltd")).toBe("You have access to the Entry Ltd portal, and Access Bank.")
  })
  it("does not double a new name that holds the old one", () => {
    expect(change("Kora and Kora Schools", "Kora", "Kora Schools")).toBe("Kora Schools and Kora Schools")
    expect(change("Kora Schools runs", "Kora Schools", "Kora")).toBe("Kora runs")
  })
  it("changes a first name only where the person is spoken to", () => {
    const text = "Thank you for your time, Peace. Peace of mind matters. Dear Peace, we agree.\nPeace, you said so."
    expect(renameIn(text, names("X Co", "Mrs. Peace Obi"), names("X Co", "Femi Ojo"))).toBe("Thank you for your time, Femi. Peace of mind matters. Dear Femi, we agree.\nFemi, you said so.")
    expect(renameIn("On Sunday, we start.", names("X Co", "Sunday Eze"), names("X Co", "Ada Eze"))).toBe("On Sunday, we start.")
    expect(renameIn("Ada Obi and Ada Obi's team", names("X Co"), names("X Co", "Femi Ojo"))).toBe("Femi Ojo and Femi Ojo's team")
  })
  it("leaves days, months and ordinary words alone, and flags them", () => {
    const contact = (text: string, was: string) => renameIn(text, names("X Co", was), names("X Co", "Bola Ade"))
    for (const [text, was] of [["Open Friday, Saturday, Sunday, and on public holidays.", "Sunday Eze"], ["Thank you for calling on Friday, Saturday, Sunday.", "Sunday Eze"], ["We test in April, May, and June.", "May Ann"], ["We cover Lagos, Victoria.", "Victoria Obi"]]) {
      expect(contact(text, was), text).toBe(text)
      expect(oldNamesIn(text, names("X Co", was), names("X Co", "Bola Ade"))).toHaveLength(1)
    }
    expect(contact("Dear Sunday, thank you. Thank you for taking the time to talk with us, Sunday.", "Sunday Eze")).toBe("Dear Bola, thank you. Thank you for taking the time to talk with us, Sunday.")
    expect(contact("Thank you for taking the time to talk with us, Halima. Today you count by hand.", "Halima Yusuf")).toBe("Thank you for taking the time to talk with us, Bola. Today you count by hand.")
  })
  it("knows a company called Access from the word access", () => {
    expect(change("Access to your booking calendar is needed. For Access and its team, Access Ltd pays.\n- **Training:** for staff", "Access Ltd", "Zenith Ltd")).toBe("Access to your booking calendar is needed. For Zenith Ltd and its team, Zenith Ltd pays.\n- **Training:** for staff")
    expect(change("Training for staff. We train at Training.", "Training", "Zenith")).toBe("Training for staff. We train at Zenith.")
    expect(change("Grill opens at 9. Every grill is new.", "Grill Ltd", "Zenith")).toBe("Grill opens at 9. Every grill is new.")
    expect(oldNamesIn("Access to your calendar.", names("Access Ltd"), names("Zenith Ltd")).map((w) => w.text)).toEqual(["Access"])
    expect(change("Kora runs three clinics.", "Kora Ltd", "Zenith")).toBe("Zenith runs three clinics.")
  })
  it("writes a name with signs in it as it is", () => expect(change("At Kora we", "Kora", "Ca$$h $& Co")).toBe("At Ca$$h $& Co we"))
  it("changes nothing when only spaces differ or a name is missing", () => {
    expect(change("At Kora we", "Kora", " Kora ")).toBe("At Kora we")
    expect(change("At Kora we", "", "Zenith")).toBe("At Kora we")
  })
  it("points out what is left of an old name", () => {
    expect(oldNamesIn("Kora Pay goes live.", names("Kora"), names("Zenith")).map((w) => w.text)).toEqual(["Kora"])
    expect(oldNamesIn("Palmgrove Dental is ready.", names("Palmgrove Dental Ltd"), names("Zenith")).map((w) => w.text)).toEqual(["Palmgrove Dental"])
    expect(oldNamesIn("Kora Schools is ready.", names("Kora"), names("Kora Schools"))).toEqual([])
    expect(oldNamesIn("Ada will help.", names("X Co", "Ada Obi"), names("X Co", "Femi Ojo"))[0].reason).toContain("Femi Ojo")
    expect(oldNamesIn("At Zenith we", names("Zenith"), names("Zenith"))).toEqual([])
  })
})

describe("what a field refuses", () => {
  const no: [keyof Intake, string[]][] = [
    ["estimated_pricing", ["-500", "- 500", "-₦500,000", "NGN -500", "₦ -2,000", "−500", ".", "-", "-5k"]],
    ["proposed_timeline", ["-3 weeks", "-3", "0 weeks", "0", "zero days", "-2 working days", "..."]],
    ["client_name", [".", "123", "ada@x.com", "<b>Ada</b>"]], ["salesperson_name", ["42", "<i>x</i>"]], ["company_name", ["-", "...", "<script>"]],
    ["client_email", ["ada..o@x.com", ".ada@x.com", "ada.@x.com"]], ["date_of_call", ["2999-01-01", "0001-01-01"]],
    ["client_needs_summary", [".", "123", "--"]], ["project_scope", ["?"]], ["goals_and_objectives", ["1"]], ["recommended_services", ["-\n-"]],
  ]
  it.each(no)("%s: %j", (key, values) => { for (const v of values) expect([v, refuse(key, v)]).toEqual([v, expect.any(String)]) })
  const yes: [keyof Intake, string[]][] = [
    ["estimated_pricing", ["₦2,850,000, half upfront", "₦500k-₦700k", "₦1,200,000 -50% upfront", "-₦1m on signing\n-₦1m on delivery", "- ₦500,000 for setup", "To be agreed after discovery", "Free pilot, then ₦200k a month", "N750k", "=N=500,000", "Naira 500,000", "five hundred thousand naira", "5000 US dollars", "0", ""]],
    ["proposed_timeline", ["6 weeks from signing", "ASAP", "Before Easter", "Ongoing", "By end of March", "- 3 weeks build\n- 1 week test", "Six weeks", "3-4 weeks", "10 weeks", ""]],
    ["client_name", ["Ada Obi", "O'Brien", "Adéọlá", "محمد", "김민수", "J."]], ["company_name", ["360", "7-Eleven", "A&B Co.", "Müller"]],
    ["client_email", ["ada.obi@x.co", "a@b.ng"]], ["project_scope", ["A website", "网站"]],
  ]
  it.each(yes)("%s takes %j", (key, values) => { for (const v of values) expect([v, refuse(key, v)]).toEqual([v, null]) })
  it("is checked in the form's own rules, so the server refuses it too", () => {
    const good = { ...EMPTY_INTAKE, client_name: "Ada", client_email: "ada@x.com", company_name: "X" }
    expect(intakeSchema.safeParse(good).success).toBe(true)
    expect(intakeSchema.safeParse({ ...good, estimated_pricing: "-500", proposed_timeline: "-3 weeks" }).error!.issues.map((i) => i.path[0])).toEqual(["proposed_timeline", "estimated_pricing"])
  })
  it("knows today in Lagos, where the day starts an hour before UTC", () => {
    vi.useFakeTimers({ now: Date.parse("2026-12-30T23:30:00Z") })
    expect([refuse("date_of_call", "2026-12-31"), refuse("date_of_call", "2027-01-01")]).toEqual([null, expect.stringContaining("future")])
    vi.useRealTimers()
  })
})

describe("what is only unusual", () => {
  it.each<[keyof Intake, string, string | null]>([
    ["estimated_pricing", "5000", "currency"], ["estimated_pricing", "2,400,000 half now", "currency"], ["estimated_pricing", "₦2,400,00", "commas"], ["estimated_pricing", "₦0", "zero"],
    ["estimated_pricing", "abc", "no amount"], ["estimated_pricing", "08031234567", "phone"], ["estimated_pricing", "TBD", "placeholder"], ["estimated_pricing", "Total ₦-500 due", "minus"],
    ["estimated_pricing", "₦2,850,000, half upfront and half when it goes live", null], ["estimated_pricing", "N2,850,000", null], ["estimated_pricing", "₦500k-₦700k", null], ["estimated_pricing", "Naira 500,000", null],
    ["estimated_pricing", "=N=500,000", null], ["estimated_pricing", "N 500,000", null], ["estimated_pricing", "five hundred thousand naira", null], ["estimated_pricing", "5000 US dollars", null], ["estimated_pricing", "₦1.2m", null],
    ["estimated_pricing", "To be agreed after discovery", null], ["estimated_pricing", "Free pilot, then ₦200k a month", null], ["estimated_pricing", "₦1,200,000 -50% upfront", null], ["estimated_pricing", "-₦1m on signing\n-₦1m on delivery", null], ["estimated_pricing", "Free pilot", null],
    ["proposed_timeline", "3", "days, weeks"], ["proposed_timeline", "3-4", "days, weeks"], ["proposed_timeline", "6 weeks, starting 18 January 2027", null], ["proposed_timeline", "ASAP", null], ["proposed_timeline", "- 3 weeks build\n- 1 week test", null],
    ["client_email", "ada@gmial.com", "ada@gmail.com"], ["client_email", "ada@gmail.con", "ada@gmail.com"], ["client_email", "ada@shop.con", "ada@shop.com"], ["client_email", "ada@x.co", null],
    ["project_scope", "[insert scope]", "placeholder"], ["project_scope", "A test of the till", null], ["company_name", "N/A", "placeholder"],
  ])("%s %j: %s", (key, value, says) => {
    if (says === null) expect(odd(key, value)).toBeNull()
    else expect(odd(key, value)).toContain(says)
  })
})

describe("a price asked for in a rewrite", () => {
  const find = (text: string, asked: string) => findUnsupported(text, ["₦2,400,000", "5 weeks"], [], asked).map((w) => w.text)
  it("is flagged, because terms belong in the form", () => {
    expect(find("The price is ₦1,000,000.", "say the price is ₦1,000,000")).toEqual(["₦1,000,000"])
    expect(find("The price is 1,000,000.", "price 1,000,000")).toEqual(["1,000,000"])
    expect(find("You get a 10% discount.", "offer a 10% discount")).toEqual(["10%", "discount"])
  })
  it("still lets the salesperson add a date or a length of time", () => {
    expect(find("A 2 weeks pilot in March.", "mention the 2 weeks pilot in March")).toEqual([])
    expect(find("The price of ₦2,400,000 stands.", "shorter")).toEqual([])
  })
})

describe("what changed since a section was written", () => {
  const was = { ...EMPTY_INTAKE, company_name: "Lantern Books", client_name: "Ada Obi", client_needs_summary: "Stock is counted by hand.", project_scope: "A stock page", goals_and_objectives: "No gaps", recommended_services: "List", proposed_timeline: "5 weeks", estimated_pricing: "₦100,000" }
  const keys = ["introduction", "proposed_solution", "deliverables", "timeline", "pricing", "next_steps"]
  const sections = (inputs: object | null) => Object.fromEntries(keys.map((k) => [k, { section: k, content: "We will do the work for Lantern Books.", instruction: null, inputs_hash: "old", inputs }])) as unknown as CurrentSections
  const changed = (now: Partial<Intake>, inputs: object | null = was) =>
    Object.fromEntries(checkSections({ ...was, ...now }, [], sections(inputs), "new").filter((c) => c.changed.length).map((c) => [c.key, c.changed]))
  it("names the field, and marks the sections that are about it", () => {
    expect(changed({ project_scope: "An app" })).toEqual({ proposed_solution: ["scope"], deliverables: ["scope"], timeline: ["scope"], pricing: ["scope"] })
    expect(changed({ estimated_pricing: "₦200,000" })).toEqual({ pricing: ["price"] })
    expect(changed({ client_needs_summary: "Orders go missing." })).toEqual({ introduction: ["client needs"], proposed_solution: ["client needs"] })
  })
  it("marks nothing for a name, which the app updates itself", () => {
    expect(changed({ company_name: "Beacon Stores", client_name: "Femi Ojo" })).toEqual({})
    expect(checkSections({ ...was, company_name: "Beacon Stores" }, [], sections(was), "new")[0].warnings).toEqual([expect.objectContaining({ text: "Lantern Books" })])
  })
  it("still says what else changed when the name was updated in the same save", () => {
    const renamed = Object.fromEntries(Object.entries(sections(was)).map(([k, v]) => [k, { ...v!, inputs_hash: "new" }]))
    expect(checkSections({ ...was, company_name: "Beacon", project_scope: "An app" }, [], renamed, "new")[4].changed).toEqual(["scope"])
  })
  it("sees every name the form has had, also after 'It still fits' or a rewrite", () => {
    const now = { ...was, company_name: "Gamma" }, text = Object.fromEntries(Object.entries(sections(now)).map(([k, v]) => [k, { ...v!, content: "At Beta we start.", inputs_hash: "new" }]))
    expect(checkSections(now, [], text, "new")[0].warnings).toEqual([])
    expect(checkSections(now, [], text, "new", [{ field: "company_name", was: "Alpha" }, { field: "company_name", was: "Beta" }])[0].warnings.map((w) => w.text)).toEqual(["Beta"])
    expect(checkSections({ ...now, company_name: "Beta" }, [], text, "new", [{ field: "company_name", was: "Beta" }])[0].warnings).toEqual([])
  })
  it("says so in general for text from before this was kept", () => expect(Object.keys(changed({ project_scope: "An app" }, null))).toHaveLength(6))
  it("gives the approver one line for each change, not one for each section", () => {
    const checks = checkSections({ ...was, project_scope: "An app", estimated_pricing: "-500" }, [], sections(was), "new")
    expect(changesInWords(checks).map(changeLine)).toEqual(["Scope changed after Proposed solution, Deliverables, Timeline and Pricing were written.", "Price changed after Pricing was written."])
    const points = pointsToCheck({ intake: { ...was, project_scope: "An app", estimated_pricing: "-500" }, input_check: null, inputs_hash: "new" } as never, sections(was), checks, [])
    expect(points).toContain("Price: “-500”. The price cannot be below zero.")
  })
})
