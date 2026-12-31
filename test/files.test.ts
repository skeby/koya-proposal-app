import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { readFileText, unpackedSize } from "@/lib/materials"

const read = (name: string) => readFileText(name, new Uint8Array(readFileSync(`test/files/${name}`)))

describe("reading supporting files", () => {
  it.each(["notes.docx", "notes.pdf"])("reads the text, the list and the table in %s", async (name) => {
    const text = await read(name)
    for (const part of ["The front desk opens at 7am", "Staff training before launch", "Lekki", "140", "₦3,200,000", "Adéọlá"]) expect(text).toContain(part)
  })
  it("refuses a scan with no text in it", () => expect(read("scan.pdf")).rejects.toThrow("No readable text was found"))
  it("says when a PDF has a password", () => expect(read("locked.pdf")).rejects.toThrow("password-protected"))
  it("refuses a small file that unpacks to something huge, before unpacking it", async () => {
    // Fifty entries in the list of contents, each claiming 4 MB.
    const entry = new Uint8Array(47), view = new DataView(entry.buffer)
    view.setUint32(0, 0x02014b50, true); view.setUint32(24, 4 * 1024 * 1024, true); view.setUint16(28, 1, true)
    const bomb = new Uint8Array(4 + 50 * 47 + 22); bomb.set([0x50, 0x4b, 3, 4]); for (let i = 0; i < 50; i++) bomb.set(entry, 4 + i * 47)
    const end = new DataView(bomb.buffer, 4 + 50 * 47); end.setUint32(0, 0x06054b50, true); end.setUint32(16, 4, true)
    await expect(readFileText("bomb.docx", bomb)).rejects.toThrow("is too large. Paste the part that matters")
    expect(unpackedSize(new Uint8Array(readFileSync("test/files/notes.docx")))).toBeGreaterThan(1000)
  })
  it("refuses a spreadsheet, which is zipped like a Word file", () => expect(read("sheet.xlsx")).rejects.toThrow("not a Word document"))
})
