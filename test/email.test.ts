import { describe, expect, it } from "vitest"
import { letterPage, letterText, type Letter } from "@/lib/email/layout"
import { renderClientEmail } from "@/lib/email/render"
import { IN_EMAIL } from "@/lib/notifications"
import { EMPTY_INTAKE } from "@/lib/proposal/fields"

const letter: Letter = {
  title: "Changes needed for Kora & Sons", status: { text: "Changes needed", tone: "wait" }, paragraphs: ["Ngozi Eze asked for changes."],
  quote: "Use <b>May</b>.\nThen send it again.", facts: [["Client", "Ada, Kora & Sons"], ["Price", "₦6,400,000"]], reason: "storage: 500",
  button: { label: "Open the proposal", link: "https://x.test/proposals/1?a=1&b=2" }, note: "Works once.", footer: "You can switch these off.",
}
/** What a person reads: the page without its tags and the line for the inbox. */
const read = (html: string) => html.replace(/<style>.*?<\/style>|<!--.*?-->|<div style="display:none.*?<\/div>/gs, "").replace(/<[^>]+>/g, " ")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ")

describe("emails to colleagues", () => {
  it("say the same with and without the design", () => {
    const seen = read(letterPage(letter)), text = letterText(letter).replace(/\s+/g, " ")
    for (const part of [letter.title, "Ngozi Eze asked for changes.", "Use <b>May</b>. Then send it again.", "Ada, Kora & Sons", "₦6,400,000", "storage: 500", "Open the proposal", letter.button.link, "Works once.", "You can switch these off."]) {
      expect(seen).toContain(part); expect(text).toContain(part)
    }
    expect(seen).toContain("Changes needed")
  })
  it("show what people typed as text, never as code", () => {
    const html = letterPage({ ...letter, title: "<img src=x onerror=1>", facts: [["Client", "<script>"]], reason: "<i>", status: { text: "<u>", tone: "bad" } })
    expect(html).not.toMatch(/<img src=x|<script|<i>|<u>|<b>May/)
    expect(html).toContain('href="https://x.test/proposals/1?a=1&amp;b=2"')
  })
  it("leave out what is not there", () => {
    const html = letterPage({ title: "T", paragraphs: ["Hi Ada,", "Choose a password."], button: letter.button, footer: "F" })
    expect(html).not.toMatch(/undefined|null|Technical reason|border-radius:99px/)
    // The inbox shows the message, not the greeting.
    expect(/display:none[^>]*>([^<]*)</.exec(html)?.[1]).toBe("Choose a password.")
  })
  it("every kind has its own status and button", () => {
    for (const k of Object.values(IN_EMAIL)) { expect(k.status.text).toBeTruthy(); expect(k.button).toBeTruthy() }
  })
})

describe("the design of every email", () => {
  const client = (over: object = {}) => renderClientEmail({ content: { intake: { ...EMPTY_INTAKE, client_name: "Halima", client_email: "a@b.co", company_name: "Sunbird", salesperson_name: "Tunde", date_of_call: "2026-12-29", ...over }, sections: {} }, link: "https://x.test/p/1", from: "f@x.test", replyTo: "t@x.test" })
  it("uses only what mail programs can draw", () => {
    for (const html of [letterPage(letter), client().html]) {
      // Outlook on Windows ignores these, and Gmail drops a whole style with a var() in it.
      expect(html).not.toMatch(/display:\s*(flex|grid|inline-flex)|var\(|oklch|<script|<svg|position:/)
      expect(html.match(/<table(?! role="presentation")/g)).toBeNull()
      // Gmail cuts an email off after 102 KB.
      expect(Buffer.byteLength(html)).toBeLessThan(20_000)
    }
  })
  it("has the facts of the proposal's cover, and leaves out a missing one", () => {
    const seen = read(client().html)
    for (const part of ["Proposal for Sunbird", "Prepared for Halima", "Prepared by Tunde, Koya Talent", "Date 29 December 2026"]) expect(seen).toContain(part)
    expect(read(client({ date_of_call: "" }).html)).not.toMatch(/Date|To confirm/)
  })
  it("sets Arabic names without squeezing the letters", () => {
    expect(client().html).toContain("letter-spacing"); expect(client({ company_name: "النخيل" }).html).not.toContain("letter-spacing")
  })
  it("reads the same as the plain text", () => {
    const { html, text } = client(), seen = read(html)
    for (const part of text.replace("You can view the proposal here: ", "").split("\n\n").flatMap((p) => p.split("\n"))) expect(seen).toContain(part)
  })
})
