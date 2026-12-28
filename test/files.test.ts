import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { readFileText } from "@/lib/materials"

const read = (name: string) => readFileText(name, new Uint8Array(readFileSync(`test/files/${name}`)))

describe("reading supporting files", () => {
  it.each(["notes.docx", "notes.pdf"])("reads the text, the list and the table in %s", async (name) => {
    const text = await read(name)
    for (const part of ["The front desk opens at 7am", "Staff training before launch", "Lekki", "140", "₦3,200,000", "Adéọlá"]) expect(text).toContain(part)
  })
  it("refuses a scan with no text in it", () => expect(read("scan.pdf")).rejects.toThrow("No readable text was found"))
  it("says when a PDF has a password", () => expect(read("locked.pdf")).rejects.toThrow("password-protected"))
  it("refuses a spreadsheet, which is zipped like a Word file", () => expect(read("sheet.xlsx")).rejects.toThrow("not a Word document"))
})
