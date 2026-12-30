import { describe, expect, it } from "vitest"
import { marked, sourceOf } from "@/lib/proposal/quote"

const email = { id: "a", name: "Email from Tari", content: "Hello,\n\nAs agreed on the phone, the price\nis ₦1,100,000. That’s for both hotels.\nTari" }
const notes = { id: "b", name: "Notes", content: "They want it by March. Budget: 2,000,000 (maybe)." }
const marks = (text: string, quotes: string[]) => marked(text, quotes).filter((p) => p.mark).map((p) => p.text)

describe("where the material says something", () => {
  it("finds a quote, also across a line break and with other quote marks", () => {
    expect(sourceOf("the price is ₦1,100,000", [notes, email])).toEqual({ id: "a", name: "Email from Tari" })
    expect(sourceOf("That's for both hotels", [notes, email])?.id).toBe("a")
    expect(sourceOf("AS AGREED ON THE PHONE", [notes, email])?.id).toBe("a")
  })
  it("goes by the amount if the quote is not word for word", () => {
    expect(sourceOf("a price of ₦1,100,000", [notes, email])?.id).toBe("a")
    expect(marks(email.content, ["a price of ₦1,100,000"])).toEqual(["₦1,100,000"])
  })
  it("does not find a number inside a longer one", () => {
    expect(sourceOf("about 15 branches", [{ id: "x", name: "X", content: "Since 2015 they grew to 150." }])).toBeNull()
    expect(marks("We want 15 of them, at $ 15.", ["about 15 branches"])).toEqual(["15"])
  })
  it("names nothing if it is not there, or could be in two places", () => {
    expect(sourceOf("the price is ₦900,000", [notes, email])).toBeNull()
    expect(sourceOf("a price of 1,100,000", [email, { ...email, id: "c", name: "Copy" }])).toBeNull()
    expect(sourceOf("  ", [email])).toBeNull()
    expect(sourceOf("cheaper", [notes, email])).toBeNull()
  })
  it("reads signs in a quote as they stand", () => expect(sourceOf("2,000,000 (maybe).", [notes, email])?.id).toBe("b"))
  it("marks the words and loses nothing", () => {
    const pieces = marked(email.content, ["the price is ₦1,100,000", "price is", "not there"])
    expect(pieces.map((p) => p.text).join("")).toBe(email.content)
    expect(marks(email.content, ["the price is ₦1,100,000", "price is", "not there"])).toEqual(["the price\nis ₦1,100,000"])
    expect(marked("abc", [])).toEqual([{ text: "abc", mark: false }])
  })
})
