import { describe, expect, it } from "vitest"
import { withoutNames } from "@/lib/ai/models"
import { safePath } from "@/lib/safe-path"
import { renderClientEmail, emailFingerprint } from "@/lib/email/render"
import { findUnsupported } from "@/lib/proposal/claims"
import { buildDocument, missingFields, parseText } from "@/lib/proposal/document"
import { fromEditor, tidy, toEditor, type Node } from "@/lib/proposal/rich"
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
  it("flags a placeholder that was never filled in", () => {
    expect(flagged("Call us on [phone number 2] or ask [your name].", "x")).toEqual(expect.arrayContaining(["[phone number 2]", "[your name]"]))
    expect(flagged("We keep [sic] as it is.", "as they wrote [sic]")).toEqual([])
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
  it("tells other currencies apart, also when the number is the same", () => {
    for (const text of ["US$3,200,000", "KES 3,200,000", "3,200,000 cedis", "GH₵3,200,000", "R3,200,000 or 3,200,000 rand"]) expect(flagged(`It costs ${text}.`, "₦3,200,000").length, text).toBeGreaterThan(0)
    expect(flagged("It costs US$3,200.", "$3,200")).toEqual([])
    expect(flagged("It costs 3,200 cedis.", "GHS 3,200")).toEqual([])
  })
  it("flags a time without a number, and an address nobody gave us", () => {
    expect(flagged("It will be ready in a week, and we start tomorrow.", "soon")).toEqual(["in a week", "tomorrow"])
    expect(flagged("It is ready within a month.", "within a month")).toEqual([])
    expect(flagged("Book at https://koya-pay.example/start or www.koya.ng, or write to pay@koya-deals.com.", "x")).toEqual(["https://koya-pay.example/start", "www.koya.ng", "pay@koya-deals.com"])
    expect(flagged("See koyatalent.com/start.", "x")).toEqual(["koyatalent.com/start"])
    expect(flagged("Your site adire.ng stays as it is.", "their site is Adire.ng")).toEqual([])
    for (const text of ["We start on Monday.Then we test.", "Version 2.0 comes later, e.g. in spring.", "Node.js and next.config stay."]) expect(flagged(text, "monday 2.0 spring"), text).toEqual([])
  })
  it("points out a phone or account number that came from the notes", () => {
    const words = (form: string) => findUnsupported("Pay into 0123456789.", [form], ["account 0123456789"]).map((w) => w.reason)
    expect(words("x")).toEqual(["This looks like a phone or account number from the notes. Check that the client should see it."])
    expect(words("Pay into 0123456789")).toEqual([])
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
  it("removes characters nobody can see, and writes accents one way", () => {
    expect(cleanText("ada@example.com\u200b")).toBe("ada@example.com")
    expect(cleanText("\u202emoc.elpmaxe@ada")).toBe("moc.elpmaxe@ada")
    expect(cleanText("Ade\u0301o\u0323la\u0301")).toBe("Ad\u00e9\u1ecdl\u00e1")
    expect(cleanText("👩‍👩‍👧 می‌خواهم")).toBe("👩‍👩‍👧 می‌خواهم")
    const only = intakeSchema.safeParse({ ...EMPTY_INTAKE, client_name: "\u200b\u2060", company_name: "A", client_email: "a@b.co" })
    expect(only.error?.issues[0].message).toBe("Enter the client's name.")
  })
  it("refuses a day that does not exist", () => {
    const date = (date_of_call: string) => intakeSchema.safeParse({ ...EMPTY_INTAKE, client_name: "A", company_name: "A", client_email: "a@b.co", date_of_call }).success
    expect(["", "2026-12-29", "2024-02-29"].map(date)).toEqual([true, true, true])
    expect(["2026-02-31", "2027-02-29", "2026-13-01", "yesterday"].map(date)).toEqual([false, false, false, false])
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

describe("the reason for a failure", () => {
  it("keeps the technical detail, without naming the model or the company behind it", () => {
    expect(withoutNames('NotFoundError: 404 {"message":"model: claude-sonnet-5-6"}')).toBe('NotFoundError: 404 {"message":"model: [model]"}')
    expect(withoutNames("Your credit balance is too low to access the Anthropic API.")).toBe("Your credit balance is too low to access the [provider] API.")
    expect(withoutNames("InternalServerError: 529 overloaded_error")).toBe("InternalServerError: 529 overloaded_error")
  })
})

describe("where to go after signing in", () => {
  it("stays inside the app, however the address is written", () => {
    expect(["/clients?page=2", "/proposals/1/email"].map(safePath)).toEqual(["/clients?page=2", "/proposals/1/email"])
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "/.//evil.example/login", "/proposals/..//evil.example", "/%2e//evil.example", "/sign-in", "/sign-out", "javascript:alert(1)", undefined, ["/x"]]) expect(safePath(bad), String(bad)).toBe("/dashboard")
  })
})

describe("the section editor", () => {
  const p = (...content: Node[]): Node => ({ type: "paragraph", content }), words = (text: string, bold = false): Node => ({ type: "text", text, ...(bold && { marks: [{ type: "bold" }] }) })
  const doc = (...content: Node[]): Node => ({ type: "doc", content })
  const TEXTS = [
    "### Project scope\nWe will set up reminders.\n\nThis does not include payments.\n\n### Approach\nWe test in one clinic first.",
    "Hello **Ada**, thanks.\n- **Phones first:** each branch has one\n- Training\n\nThen we go live.",
    "1. One\n2) Two\n* Three\n\n• Four", "# Big\n## Small\nA line\nand the next", "  Spaces   here \n\n\n\n and there  ",
    "2 ** 3 = 8, and a*b*c", "-10% for early payment", "**All bold**", "", "\n\n", "شكرا لكم\n\n- صفحة الطلب\n\n感谢您", "₦1,600,000 (**half upfront**), half later", "<b>not a tag</b> & done",
  ]
  it("draws the same proposal after a text went through the editor", () => {
    for (const text of TEXTS) {
      expect(parseText(tidy(text)), text).toEqual(parseText(text))
      expect(tidy(tidy(text)), text).toBe(tidy(text))
    }
  })
  it("writes text the way the AI does, so an untouched section has nothing to save", () => {
    expect(tidy(TEXTS[0])).toBe(TEXTS[0])
    expect(tidy("- a\n- b\n\nText")).toBe("- a\n- b\n\nText")
  })
  it("never leaves a star or an empty mark behind", () => {
    expect(fromEditor(doc(p(words("Hi "), words(" Ada ", true), words("there"))))).toBe("Hi  **Ada** there")
    expect(fromEditor(doc(p(words("a", true), words("b*c", true), words("**", true))))).toBe("**abc**")
    expect(fromEditor(doc(p(words("  ", true)), p(), { type: "heading", content: [words("Scope")] }, { type: "bulletList", content: [{ type: "listItem", content: [p()] }, { type: "listItem", content: [p(words("x"))] }] }))).toBe("### Scope\n- x")
  })
  it("gives the editor only what it knows", () => {
    expect(toEditor("")).toEqual(doc({ type: "paragraph" }))
    expect(toEditor("### A\nb **c**\n- d")).toEqual(doc({ type: "heading", attrs: { level: 3 }, content: [words("A")] }, p(words("b "), words("c", true)), { type: "bulletList", content: [{ type: "listItem", content: [p(words("d"))] }] }))
  })
})
