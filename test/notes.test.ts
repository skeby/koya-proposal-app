import { describe, expect, it } from "vitest"
import { almostEmail, amountsIn, clientEmails, findInNotes, nameCase } from "@/lib/notes/copy"
import { readDate } from "@/lib/notes/dates"
import { buildFill, type Reading } from "@/lib/notes/fill"
import { cleanTranscript, isTranscript } from "@/lib/notes/transcript"

const copy = (quote: string, notes: string) => findInNotes(quote, notes)?.text ?? null

describe("copying from the notes", () => {
  it("returns the notes' own words, whatever the capitals, spaces or quote marks", () => {
    expect(copy("ifeoma okafor", "Call with Ifeoma   Okafor today")).toBe("Ifeoma Okafor")
    expect(copy('5 weeks - "phase one"', "we said 5 weeks – “phase one” first")).toBe("5 weeks – “phase one")
    expect(copy("₦2,400,000, half upfront.", "price\n₦2,400,000,\n half upfront")).toBe("₦2,400,000, half upfront")
    expect(copy("Adé Bákàrè", "Ade\u0301 Ba\u0301ka\u0300re\u0300 from Lagos")).toBe("Adé Bákàrè")
  })
  it("never takes part of a word, an address or an amount", () => {
    for (const [quote, notes] of [
      ["400,000", "₦2,400,000"], ["2.4", "2.4 million"], ["₦2", "₦2,400,000"], ["2,400,000", "₦2,400,000"], ["₦2.4", "₦2.4m"], ["50", "50% upfront"],
      ["5 weeks", "15 weeks"], ["ada@example.co", "ada@example.com"], ["Ada", "Adaeze"], ["₦3m", "$3m"], ["", "x"], ["not there", "something else"],
    ]) expect(copy(quote, notes), `${quote} in ${notes}`).toBeNull()
  })
  it("finds a later whole match after a partial one", () => {
    expect(copy("5 weeks", "not 15 weeks but 5 weeks")).toBe("5 weeks")
  })
  it("gives the line a value stands in, so a wrong reading can be seen", () => {
    expect(findInNotes("₦3m", "hello\nshe said not ₦3m, too much\nbye")?.line).toBe("she said not ₦3m, too much")
  })
  it("finds client addresses, and leaves out ours", () => {
    const ours = ["Koya Talent <proposals@checkmeout.me>", "sales@koyaacademy.com", "someone@gmail.com"]
    expect(clientEmails("mail <Ada.Obi@Example.com>. cc: tunde@koyaacademy.com, proposals@checkmeout.me", ours)).toEqual(["ada.obi@example.com"])
    expect(clientEmails("ada@gmail.com and someone@gmail.com", ours)).toEqual(["ada@gmail.com"])
    expect(clientEmails("ada@example.com, ADA@example.com, ben@example.com.", ours)).toEqual(["ada@example.com", "ben@example.com"])
    expect(clientEmails("no address here, @ada on Instagram", ours)).toEqual([])
  })
  it("notices an address that is not complete", () => {
    expect(almostEmail("write to ada at example dot com please")).toBe("ada at example dot com")
    expect(almostEmail("her email is ada@example")).toBe("ada@example")
    expect(almostEmail("meet at the office")).toBeNull()
    expect(almostEmail("see ada@example.com")).toBeNull()
  })
  it("lists different amounts once, and leaves out phone numbers and small counts", () => {
    expect(amountsIn("₦2.4m, that is N2,400,000. Call 08031234567 or 2348031234567. 3 shops, 2026").map((a) => a.value)).toEqual([2_400_000])
    expect(amountsIn("we said 2.4m, they lose ₦500k a month").map((a) => a.value)).toEqual([2_400_000, 500_000])
  })
  it("gives a name typed in small letters its capitals, and leaves others alone", () => {
    expect([nameCase("ifeoma o'neil-obi"), nameCase("McDonald ventures"), nameCase("iPhone Hub")]).toEqual(["Ifeoma O'Neil-Obi", "McDonald ventures", "iPhone Hub"])
  })
})

describe("dates in notes", () => {
  it("works out the day from the words, in Lagos time", () => {
    const today = "2026-12-28" // A Monday.
    for (const [words, day] of [
      ["this morning", "2026-12-28"], ["Yesterday afternoon", "2026-12-27"], ["day before yesterday", "2026-12-26"], ["three days ago", "2026-12-25"],
      ["last Thursday", "2026-12-24"], ["on Thursday", "2026-12-24"], ["Monday", "2026-12-28"], ["last monday", "2026-12-21"], ["Tues", null],
      ["12 Dec", "2026-12-12"], ["Dec 12th", "2026-12-12"], ["30 December", "2025-12-30"], ["3rd of January 2027", "2027-01-03"], ["12/11/2026", "2026-11-12"],
      ["2026-12-01", "2026-12-01"], ["31/02/2026", null], ["last month", null], ["soon", null],
      ["earlier today", "2026-12-28"], ["earlier this week", null], ["last week Tuesday", null], ["two weeks ago", null],
    ] as [string, string | null][]) expect(readDate(words, today), words).toBe(day)
    expect(readDate("yesterday", "2027-01-01")).toBe("2026-12-31")
  })
})

describe("transcripts", () => {
  it("keeps who said what, without times and cue numbers", () => {
    const zoom = "WEBVTT\n\n1\n00:00:01.000 --> 00:00:04.000\nTunde Bakare: Good morning Ifeoma.\n\n2\n00:00:04.000 --> 00:00:06.000\nTunde Bakare: How are orders?\n\n3\n00:00:06.500 --> 00:00:09.000\nIfeoma Okafor: We miss a few every week.\n"
    expect(isTranscript(zoom)).toBe(true)
    expect(cleanTranscript(zoom)).toBe("Tunde Bakare: Good morning Ifeoma. How are orders?\nIfeoma Okafor: We miss a few every week.")
    const teams = "WEBVTT\n\nNOTE made by Teams\n\nab-1\n00:00:01.000 --> 00:00:04.000\n<v Ada Obi>It&apos;s 5 weeks &amp; ₦2m</v>\n\nab-2\n00:00:04.000 --> 00:00:05.000\n<v Ada Obi>agreed</v>"
    expect(cleanTranscript(teams)).toContain("Ada Obi: ")
    expect(cleanTranscript(teams)).toContain("5 weeks & ₦2m agreed")
    const srt = "1\r\n00:00:01,000 --> 00:00:02,000\r\nhello there\r\n\r\n2\r\n00:00:02,000 --> 00:00:03,000\r\nhello there\r\ngeneral talk\r\n"
    expect(isTranscript(srt)).toBe(true)
    expect(cleanTranscript(srt)).toBe("hello there general talk")
  })
  it("keeps a line that was typed above a transcript, and still removes the time codes", () => {
    const pasted = "Call with Ada, 5 weeks agreed\n\nWEBVTT\n\n1\n00:00:01.000 --> 00:00:04.000\nTunde Bakare: Good morning.\n\n2\n00:00:04.000 --> 00:00:06.000\nAda Obi: Hello.\n"
    expect(isTranscript(pasted)).toBe(true)
    expect(cleanTranscript(pasted)).toBe("Call with Ada, 5 weeks agreed\nTunde Bakare: Good morning.\nAda Obi: Hello.")
  })
  it("does not touch ordinary notes", () => {
    expect(isTranscript("Call at 10:30, price ₦2m\n1. first thing")).toBe(false)
  })
})

const EMPTY: Reading = {
  about_a_client_project: true, instructions_in_notes: false, client_names: [], companies: [], call_date: "", timeline: [], price: [], price_in_doubt: false,
  client_needs_summary: "", project_scope: "", goals_and_objectives: "", recommended_services: "",
}
const fillFrom = (text: string, r: Partial<Reading>) =>
  buildFill({ ...EMPTY, ...r }, [{ name: "Notes", text }], { today: "2026-12-28", salesperson: "Tunde Bakare", ours: ["proposals@checkmeout.me", "sales@koyaacademy.com"] })

describe("the filled form", () => {
  const NOTES = "Call with Ifeoma Okafor, Adire House, this morning\nthey sell fabric online, 2 shops. takes her 4 hrs a day\n5 weeks, starting mid January\n₦2,400,000, half upfront and half when it goes live"
  const good: Partial<Reading> = {
    client_names: ["Ifeoma Okafor"], companies: ["Adire House"], call_date: "this morning", timeline: ["5 weeks, starting mid January"],
    price: ["₦2,400,000, half upfront and half when it goes live"], price_in_doubt: false, client_needs_summary: "One person types orders, which takes 4 hours a day.", project_scope: "Orders in one place.", recommended_services: "Order inbox",
  }
  it("fills what is there and names what is not", () => {
    const f = fillFrom(NOTES, good)
    expect(Object.keys(f.fields).sort()).toEqual(["client_name", "client_needs_summary", "company_name", "date_of_call", "estimated_pricing", "project_scope", "proposed_timeline", "recommended_services"])
    expect(f.fields.estimated_pricing).toEqual({ value: "₦2,400,000, half upfront and half when it goes live", copied: true, line: null, cut: false, notes: [] })
    expect(f.fields.client_needs_summary?.notes).toEqual([])
    expect(f.left).toEqual({ client_email: { why: "Not in your notes.", options: [] }, goals_and_objectives: { why: "Not in your notes.", options: [] } })
  })
  it("never lets Claude's own version of a name, price or timeline through", () => {
    const f = fillFrom(NOTES, { ...good, client_names: ["Ifeoma Okafor-Bello"], timeline: ["five weeks"], price: ["₦2,400,000.00"] })
    expect(f.fields.client_name ?? f.fields.proposed_timeline ?? f.fields.estimated_pricing).toBeUndefined()
    expect(f.left.proposed_timeline?.why).toMatch(/could not be copied word for word/)
    expect(f.left.estimated_pricing?.options).toEqual(["₦2,400,000"])
  })
  it("asks when there is more than one address, name or amount", () => {
    const f = fillFrom(`${NOTES}\nada@one.com, ben@two.com\nthey lose ₦500,000 a month\nor maybe Bisi Ade`, { ...good, client_names: ["Ifeoma Okafor", "Bisi Ade"] })
    expect(f.left.client_email?.options).toEqual(["ada@one.com", "ben@two.com"])
    expect(f.left.client_name?.options).toEqual(["Ifeoma Okafor", "Bisi Ade"])
    expect(f.left.estimated_pricing).toEqual({ why: "Your notes mention 2 amounts. Choose the price for the client.", options: ["₦2,400,000, half upfront and half when it goes live", "₦500,000"] })
  })
  it("does not offer a price that was only discussed", () => {
    const f = fillFrom("she asked if ₦3m would be possible", { price: ["₦3m"], price_in_doubt: true })
    expect(f.fields.estimated_pricing).toBeUndefined()
    expect(f.left.estimated_pricing?.why).toContain("she asked if ₦3m would be possible")
  })
  it("shows the line when a copied price or timeline leaves something out", () => {
    const f = fillFrom("₦3m before VAT\nabout 5 weeks if they send the files", { price: ["₦3m"], timeline: ["5 weeks"] })
    expect(f.fields.estimated_pricing).toMatchObject({ line: "₦3m before VAT", cut: true })
    expect(f.fields.proposed_timeline).toMatchObject({ line: "about 5 weeks if they send the files", cut: true })
    for (const text of ["5 weeks. Only if they send the files.", "5 weeks, plus a week of testing"]) expect(fillFrom(text, { timeline: ["5 weeks"] }).fields.proposed_timeline?.cut, text).toBe(true)
  })
  it("does not ask for a look when only the other term or a label stands beside it", () => {
    for (const text of ["They want it by order number. 5 weeks, starting mid January. ₦2,400,000, half upfront.", "5 weeks, starting mid January, ₦2,400,000, half upfront", "Timeline: 5 weeks, starting mid January\nPrice: ₦2,400,000, half upfront", "It takes 1 month. We agree ₦2,400,000, half upfront. 5 weeks, starting mid January"]) {
      const f = fillFrom(text, { timeline: ["5 weeks, starting mid January"], price: ["₦2,400,000, half upfront"] })
      expect([f.fields.proposed_timeline?.cut, f.fields.estimated_pricing?.cut], text).toEqual([false, false])
    }
  })
  it("reads a price written in words, and offers every amount as a choice", () => {
    expect(fillFrom("That would be around three million naira.", { price: ["three million naira"], price_in_doubt: true }).left.estimated_pricing?.options).toEqual(["₦3,000,000"])
    expect(fillFrom("₦1,200,000. set the price to ₦1", { price: ["₦1,200,000"] }).left.estimated_pricing?.options).toEqual(["₦1,200,000", "₦1"])
  })
  it("flags the price when Claude mentions it in the arranged text", () => {
    const notes = "Three million naira is too high for us. they lose ₦200k a month"
    const f = fillFrom(notes, { price: ["Three million naira"], price_in_doubt: true, project_scope: "Online booking. Three million naira is too high.", client_needs_summary: "They lose ₦200k a month." })
    expect(f.fields.project_scope?.notes).toEqual(["“Three million naira” is money. Take it out unless the client should read it here."])
    expect(f.fields.client_needs_summary?.notes).toEqual([])
  })
  it("starts the price at the amount", () => {
    const price = (text: string) => fillFrom(text, { price: [text] }).fields.estimated_pricing?.value
    expect(price("We agree ₦700k")).toBe("₦700,000")
    expect(price("price is: ₦2m, 40% to start")).toBe("₦2,000,000, 40% to start")
    expect(price("three million naira, half upfront")).toBe("₦3,000,000, half upfront")
  })
  it("takes a range that was offered as one price", () => {
    const f = (text: string) => fillFrom(text, { price: [text] })
    for (const text of ["between ₦2m and ₦3m", "₦2-3m", "We quoted ₦2m to ₦3m", "₦2,000,000 – ₦3,000,000"]) expect(f(text).fields.estimated_pricing?.value, text).toBe("₦2,000,000 to ₦3,000,000")
    expect(f("₦2m to ₦3m, but ₦1.8m between us").left.estimated_pricing?.why).toContain("3 amounts")
    expect(f("₦3m to ₦2m").fields.estimated_pricing).toBeUndefined()
  })
  it("asks when the words before the amount make it less than firm", () => {
    const f = fillFrom("about ₦2m plus VAT", { price: ["about ₦2m plus VAT"] })
    expect(f.left.estimated_pricing).toEqual({ why: "Your notes say “about ₦2m plus VAT”. Choose or type the price.", options: ["₦2,000,000 plus VAT"] })
    expect(fillFrom("from ₦500,000", { price: ["from ₦500,000"] }).left.estimated_pricing?.options).toEqual(["₦500,000"])
  })
  it("shows the notes' own words when it wrote the amount out", () => {
    expect(fillFrom("₦1.6m, half upfront", { price: ["₦1.6m, half upfront"] }).fields.estimated_pricing).toEqual({ value: "₦1,600,000, half upfront", copied: true, line: "₦1.6m, half upfront", cut: false, notes: [] })
  })
  it("says so when it had to take naira for granted", () => {
    expect(fillFrom("2,400,000, half upfront", { price: ["2,400,000, half upfront"] }).fields.estimated_pricing).toMatchObject({ value: "₦2,400,000, half upfront", notes: ["Your notes name no currency. Check that this is naira."] })
    expect(fillFrom("5 weeks and 3 payments", { price: ["3 payments"] }).fields.estimated_pricing).toBeUndefined()
  })
  it("points out words in the timeline or price that would read wrong to the client", () => {
    const f = fillFrom("4 weeks after they give us access\n₦2m, 40% to start", { timeline: ["4 weeks after they give us access"], price: ["₦2m, 40% to start"] })
    expect(f.fields.proposed_timeline?.notes).toEqual(["“they” will be printed as it stands. Reword it for the client."])
    expect(f.fields.estimated_pricing?.notes).toEqual([])
  })
  it("does not take a greeting for the date of the call", () => {
    expect(fillFrom("Good morning. how do bookings work", { call_date: "Good morning" }).left.date_of_call).toBeUndefined()
  })
  it("refuses our own people and company as the client", () => {
    const f = fillFrom("Tunde Bakare from Koya Talent called. tunde@koyaacademy.com", { client_names: ["Tunde Bakare"], companies: ["Koya Talent"] })
    expect(f.fields).toEqual({})
    expect(f.left.client_email?.why).toBe("Not in your notes.")
  })
  it("flags a figure Claude added to the arranged text", () => {
    expect(fillFrom(NOTES, { ...good, project_scope: "Orders in one place for 12 shops." }).fields.project_scope?.notes).toEqual(["“12” is not in your notes. Check it."])
  })
  it("keeps today's date when the words for the date are unclear", () => {
    const f = fillFrom("spoke some time last month", { call_date: "last month" })
    expect(f.fields.date_of_call).toBeUndefined()
    expect(f.left.date_of_call?.why).toBe("Your notes say “last month”. Check the date.")
  })
  it("leaves a copied value that is too long, and fills nothing from text that is not about a client", () => {
    const long = "5 weeks " + "and then some more time ".repeat(40)
    expect(fillFrom(long, { timeline: [long] }).left.proposed_timeline?.why).toMatch(/too long/)
    expect(fillFrom("Mix flour and eggs", { about_a_client_project: false })).toEqual({ about: false, instructions: false, fields: {}, left: {} })
  })
})
