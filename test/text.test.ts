import { describe, expect, it } from "vitest"
import { renderClientEmail, emailFingerprint } from "@/lib/email/render"
import { findUnsupported } from "@/lib/proposal/claims"
import { buildDocument, missingFields, parseText } from "@/lib/proposal/document"
import { cleanText, EMPTY_INTAKE, intakeSchema, plainWords } from "@/lib/proposal/fields"
import { onlyMissing } from "@/lib/proposal/review"

const flagged = (text: string, ...given: string[]) => findUnsupported(text, given).map((w) => w.text)

describe("figures and promises nobody gave us", () => {
  it("accepts the same number written another way", () => {
    expect(flagged("It costs ₦3.5m over three clinics.", "₦3,500,000", "3 clinics")).toEqual([])
    expect(flagged("About 3,500,000 naira for 3 clinics", "3.5 million naira, three clinics")).toEqual([])
  })
  it("flags invented numbers, percentages, dates and results", () => {
    expect(flagged("Clients saw a 45% drop by 15 March.", "18% no-shows")).toEqual(expect.arrayContaining(["45%", "15", "March"]))
    expect(flagged("We run two workshops.", "a workshop")).toEqual(["two workshops"])
  })
  it("flags guarantees, discounts and other clients", () => {
    expect(flagged("We guarantee this. Our other clients love it, and there is a discount.", "x")).toEqual(expect.arrayContaining(["guarantee", "discount", "Our other clients"]))
    expect(flagged("The 10% discount applies.", "Agreed a 10% discount")).toEqual([])
  })
  it("compares numbers with their unit and currency", () => {
    const given = "₦3,200,000, 50% at the start. 6 weeks. 3 hours a day at three clinics. 4 to 8 people."
    for (const [text, hit] of [
      ["It costs $3,200,000.", "$3,200,000"], ["Done in 6 months.", "6 months"], ["Ready in 3 days.", "3 days"], ["Ready in three days.", "three days"],
      ["Expect 50% fewer no-shows.", "50% fewer"], ["We start in May.", "in May"], ["We cut no-shows in half.", "in half"],
      ["We helped dozens of dental groups.", "dozens of"], ["We helped clinics like yours.", "clinics like yours"],
      ["Our proven track record helps.", "proven track record"], ["Training is complimentary.", "complimentary"], ["It has a warranty.", "warranty"], ["Support is 24/7.", "24/7"],
    ]) expect(flagged(text, given), text).toContain(hit)
    for (const text of [
      "₦3.2 million over 6 weeks.", "The 6-week plan covers three clinics.", "NGN 3,200,000 in total.", "It saves 3 hours a day.",
      "We may use GPT-4 for this.", "You may start when ready.", "Pay 50 percent first.", "For 4-8 people.",
    ]) expect(flagged(text, given), text).toEqual([])
    expect(flagged("Allow 4 to 6 weeks, or 4-6 weeks.", "4 to 6 weeks")).toEqual([])
    expect(flagged("Allow 4 to 6 weeks.", "4 to 6 months")).toEqual(["4 to 6 weeks", "6 weeks"])
  })
  it("reads amounts, units and numbers the way people here type them", () => {
    expect(flagged("₦3,200,000 over 4 hours.", "N3,200,000. 4 hrs a day")).toEqual([])
    expect(flagged("It takes 5 weeks, 2 months and 90 minutes.", "5 wks, 2 mths, 90 mins")).toEqual([])
    expect(flagged("₦750,000 and ₦500,000", "N750k now, #500,000 later")).toEqual([])
    expect(flagged("Two million naira for twenty-five people.", "₦2m, 25 people")).toEqual([])
    for (const [text, hit] of [
      ["It costs N750k a month.", "N750k"], ["Ready in one month.", "one month"], ["We bring sixteen engineers.", "sixteen engineers"],
      ["You get free support for life.", "free support"], ["You get support for life.", "for life"], ["Twenty-one people.", "Twenty-one people"],
    ]) expect(flagged(text, "x"), text).toContain(hit)
    for (const text of ["Feel free to ask.", "It frees one person.", "Route N1 is #1.", "One view of all of it."]) expect(flagged(text, "route n1, 1"), text).toEqual([])
  })
  it("does not let a price from the notes through as if it were agreed", () => {
    const words = (text: string) => findUnsupported(text, ["₦3,200,000"], ["we can go down to ₦2.8m if they push. They lose 40 orders a week"]).map((w) => w.text)
    expect(words("We can do this for ₦2,800,000.")).toEqual(["₦2,800,000"])
    expect(words("We can do this for 2.8 million.")).toEqual(["2.8 million"])
    expect(words("The price is ₦3.2m. You lose 40 orders a week.")).toEqual([])
  })
  it("lets Claude count its own list, but only if the count is right and names nothing", () => {
    const list = "\n\n- An order page\n- A kitchen screen\n- A daily report\n\nTaking payments is not included."
    for (const intro of ["We will build three things:", "We will build 3 main parts:", "The work has three clear steps:"]) expect(flagged(intro + list, "x"), intro).toEqual([])
    expect(flagged("We will build three things:\n1. A page\n2. A screen\n3. A report", "x")).toEqual([])
    expect(flagged("We will build four things:" + list, "x")).toEqual(["four things"])
    expect(flagged("We will connect three branches:" + list, "x")).toEqual(["three branches"])
    expect(flagged("We will finish three weeks earlier:" + list, "x")).toContain("three weeks")
    expect(flagged("We will build three things.", "x")).toEqual(["three things"])
    expect(flagged("We will build three things for 40 rooms:" + list, "x")).toEqual(["40"])
  })
  it("ignores list numbering and ordinary words", () => {
    expect(flagged("1. Sign\n2. Start\nOne team, first step, someone.", "x")).toEqual([])
  })
})

describe("the document", () => {
  const intake = { ...EMPTY_INTAKE, client_name: "Amara", company_name: "Palmgrove", estimated_pricing: "₦3,200,000 to ₦3,500,000", date_of_call: "2026-12-28" }
  it("prints the price exactly as typed and marks gaps", () => {
    const doc = buildDocument({ intake, sections: { pricing: "Covers it all." } })
    expect(doc.sections[4].blocks[0]).toEqual({ type: "fact", label: "Estimated price", value: "₦3,200,000 to ₦3,500,000" })
    expect(doc.sections[3].blocks[0]).toMatchObject({ type: "gap", field: "proposed_timeline" })
    expect(doc.facts[2].value).toBe("28 December 2026")
    expect(missingFields(intake)).toContain("project_scope")
  })
  it("reads headings, lists and bold, and leaves markup as text", () => {
    expect(parseText("### Scope\nHi **you**\n- a\n- b\n\n<script>x</script>")).toEqual([
      { type: "heading", text: "Scope" }, { type: "paragraph", runs: [{ text: "Hi " }, { text: "you", bold: true }] },
      { type: "list", items: [[{ text: "a" }], [{ text: "b" }]] }, { type: "paragraph", runs: [{ text: "<script>x</script>" }] },
    ])
  })
})

describe("the form", () => {
  const ok = { ...EMPTY_INTAKE, client_name: " Amara ", client_email: " Amara@Example.com ", company_name: "P" }
  it("trims, removes NUL characters and keeps line breaks", () => {
    const out = intakeSchema.parse({ ...ok, project_scope: "a\u0000b\r\nc" })
    expect(out.client_name).toBe("Amara")
    expect(out.project_scope).toBe("ab\nc")
  })
  it("refuses an address with something extra around it, before a proposal is written for it", () => {
    const email = (client_email: string) => intakeSchema.safeParse({ ...EMPTY_INTAKE, client_name: "Ada", company_name: "Ada Ltd", client_email }).success
    for (const bad of ["ada@example.com,", "ada@example.com.", "ada@example..com", "<ada@example.com>", "ada@example.com;bola@example.com", "ada,b@example.com", "ada@example", "ada@-example.com"]) expect(email(bad), bad).toBe(false)
    for (const good of [" Ada@Example.com ", "o'neil+work@ex-ample.co.uk", "delivered+adire@resend.dev", "a_b.c-d@mail.example.ng"]) expect(email(good), good).toBe(true)
  })
  it("leaves out half an emoji, which the database cannot store", () => {
    expect(cleanText("ready \ud83d now").isWellFormed()).toBe(true)
    expect(cleanText("ready 😀 now")).toBe("ready 😀 now")
  })
  it("refuses a missing company, a bad email and very long text", () => {
    expect(intakeSchema.safeParse({ ...ok, company_name: "  " }).success).toBe(false)
    expect(intakeSchema.safeParse({ ...ok, client_email: "amara@" }).success).toBe(false)
    expect(intakeSchema.safeParse({ ...ok, project_scope: "x".repeat(5000) }).success).toBe(false)
  })
})

describe("the client email", () => {
  const make = (over: object = {}) => renderClientEmail({
    content: { intake: { ...EMPTY_INTAKE, client_name: "Amara", client_email: "A@B.co", company_name: "P & <b>Co</b>", salesperson_name: "Tunde", ...over }, sections: {} },
    link: "https://x.test/p/1", from: "f@x.test", replyTo: "t@x.test",
  })
  it("shows symbols in names as text, never as code", () => {
    const e = make()
    expect(e.subject).toBe("Proposal for P & <b>Co</b>")
    expect(e.html).not.toContain("<b>Co")
    expect(make({ client_name: "<img src=x>" }).html).toContain("Hi &lt;img src=x&gt;,")
    expect(e.attachment).toBe("Proposal for P b Co b.pdf")
  })
  it("names missing details and never leaves a template field", () => {
    expect(make({ client_name: " ", salesperson_name: "" }).missing).toEqual(["client name", "salesperson"])
    expect(make().html + make().text).not.toContain("{{")
  })
  it("keeps line breaks out of the subject", () => {
    expect(make({ company_name: "P\r\nBcc: x@y.z" }).subject).toBe("Proposal for P Bcc: x@y.z")
  })
  it("changes its fingerprint when anything changes", () => {
    expect(emailFingerprint(make(), "a.pdf")).toBe(emailFingerprint(make(), "a.pdf"))
    expect(emailFingerprint(make(), "a.pdf")).not.toBe(emailFingerprint(make({ client_name: "B" }), "a.pdf"))
    expect(emailFingerprint(make(), "a.pdf")).not.toBe(emailFingerprint(make(), "b.pdf"))
  })
})

describe("words from Claude's answers", () => {
  it("does not call something a disagreement when one side only leaves it out", () => {
    const only = (form_says: string, material_says: string) => onlyMissing({ form_says, material_says })
    // The two from the live test on 29 December.
    expect(only("Client email is a@b.co, company Coral Bay Hotel; no location details given", "Site visit notes describe 72 rooms on 4 floors, which the form does not mention")).toBe(true)
    expect(only("Recommended services list only the order page", "Night manager wants a message, which is not in the recommended services")).toBe(true)
    expect(only("The form doesn't say who trains the staff", "Ada trains the staff")).toBe(true)
    for (const [form, material] of [
      ["₦3,200,000", "a budget of ₦2,000,000"], ["nothing", "₦2,000,000"], ["Taking payments is not included", "They want guests to pay on the page"],
      ["6 weeks", "They need it before 20 January"], ["Amara Nwosu", "Amarachi Nwosu"], ["No training", "Training for 12 staff"], ["Training is not in stock", "x"],
    ]) expect(only(form, material), `${form} / ${material}`).toBe(false)
  })
  it("shows the form's labels and not its field names", () => {
    expect(plainWords("estimated_pricing differs from proposed_timeline")).toBe("price differs from timeline")
    expect(plainWords("What is the client's name?")).toBe("What is the client's name?")
  })
})
