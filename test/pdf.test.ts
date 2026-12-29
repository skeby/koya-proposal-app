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
  it("never prints one character as another, and shows a gap where the font has no letter", async () => {
    const text = await readFileText("proposal.pdf", new Uint8Array(await renderPdf(buildDocument({ intake: { ...intake, estimated_pricing: "5,000 원 ↔ ₦1,000" }, sections: { ...sections, timeline: "Ẹ ṣé, Ọ̀gbẹ́ni Ɓala." } }))))
    expect(text).toContain("5,000 □ ↔ ₦1,000")
    expect(text).toContain("Ɓala.")
  })
  it("keeps every line of a very long price", async () => {
    const lines = Array.from({ length: 60 }, (_, i) => `Part ${i + 1}: ₦${i + 1},000`)
    const text = await readFileText("proposal.pdf", new Uint8Array(await renderPdf(buildDocument({ intake: { ...intake, estimated_pricing: lines.join("\n") }, sections }))))
    for (const line of lines) expect(text).toContain(line)
  })
  it("prints Arabic, Chinese and Japanese, with the bold weight too, and keeps the file small", async () => {
    const pdf = await renderPdf(buildDocument({
      intake: { ...intake, company_name: "شركة النور", client_name: "王小明", estimated_pricing: "五千元, half at the start" },
      sections: { ...sections, introduction: "感谢您抽出时间与我们交谈。\n\nشكراً لكم على وقتكم.", deliverables: "- お客様の**注文ページ**\n- صفحة الطلب" },
    }))
    const text = await readFileText("proposal.pdf", new Uint8Array(pdf))
    for (const part of ["王小明", "五千元", "感谢您抽出时间与我们交谈。", "お客様の注文ページ"]) expect(text).toContain(part)
    expect(text).toMatch(/[\u0600-\u06ff\ufb50-\ufeff]{4,}/)
    expect(text).not.toContain("□")
    expect(pdf.length).toBeLessThan(100_000)
  })
  it("breaks a long address without adding a hyphen to it", async () => {
    const address = `https://example.com/${"abcdefghij".repeat(12)}`
    const text = await readFileText("proposal.pdf", new Uint8Array(await renderPdf(buildDocument({ intake, sections: { ...sections, introduction: `Your page, as it is now: ${address}` } }))))
    expect(text.replace(/\s/g, "")).toContain(address)
  })
  it("has every letter that the warning lets through, in both weights", async () => {
    await renderPdf(buildDocument({ intake, sections }))
    const { Font } = await import("@react-pdf/renderer")
    const letters = [..."ɓɗƙƴẹọṣịụṅŋɛɔɖƒɣʋ", ...Array.from({ length: 0x9fef - 0x4e00 + 1 }, (_, i) => String.fromCharCode(0x4e00 + i)),
      ...Array.from({ length: 0x6d5 - 0x620 }, (_, i) => String.fromCharCode(0x620 + i)).filter((c) => /\p{L}/u.test(c) && c !== "ڢ"), ..."あいうえおアイウエオ々ー"]
    for (const fontWeight of [400, 600]) {
      const fonts = await Promise.all(["Inter", "IBMPlexSansArabic", "NotoSansSC"].map(async (fontFamily) => {
        await Font.load({ fontFamily, fontWeight })
        return (Font.getFont({ fontFamily, fontWeight }) as unknown as { data: { hasGlyphForCodePoint: (c: number) => boolean } }).data
      }))
      expect(letters.filter((c) => cannotPrint({ intake: { ...intake, client_name: c }, sections }).length === 0 && !fonts.some((f) => f.hasGlyphForCodePoint(c.codePointAt(0)!)))).toEqual([])
    }
  })
  it("names the letters it cannot print, so nobody sends a PDF with holes in it", () => {
    expect(cannotPrint({ intake, sections })).toEqual([])
    expect(cannotPrint({ intake: { ...intake, client_name: "김민수" }, sections: { ...sections, timeline: "שלום" } })).toEqual(["김민수", "שלום"])
    expect(cannotPrint({ intake: { ...intake, client_name: "Жанна Ωmega 王小明 شكرا" }, sections })).toEqual([])
  })
})
