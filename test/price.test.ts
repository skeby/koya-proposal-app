import { describe, expect, it } from "vitest"
import { NO_PRICE, oddPrice, priceFields, priceProblem, readPrice, splitPrice, tidyPrice, topOf, typeAmount, writePrice, type Price } from "@/lib/proposal/price"

const price = (some: Partial<Price>): Price => ({ ...NO_PRICE, ...some })

describe("the amount box", () => {
  it.each([
    ["1", "1"], ["1600", "1,600"], ["1600000", "1,600,000"], ["1,6000", "16,000"], ["1,600,00", "160,000"], ["007", "7"], ["0", "0"], ["1.", "1."], ["1.5", "1.5"], ["1600.50", "1,600.50"], [" 1 600 000 ", "1,600,000"],
    ["1.6m", "1,600,000"], ["1.6M", "1,600,000"], ["850k", "850,000"], ["2bn", "2,000,000,000"], ["2.5 million", "2,500,000"], ["12mil", "12,000,000"], ["1.600.000", "1,600,000"], ["", ""],
  ])("%j shows %j", (typed, shown) => expect(typeAmount(typed)).toBe(shown))
  it.each(["-500", "-", "abc", "1.6x", "1.605", "₦500", "1..2", "12e5", "½", "1,600,000, half upfront", "٣٠٠"])("does not take %j", (typed) => expect(typeAmount(typed)).toBeNull())
})

describe("the saved line", () => {
  const all: Price[] = [
    price({ amount: "1,600,000", terms: "half upfront and half when it goes live" }), price({ amount: "1,600,000" }), price({ amount: "2,000,000", upTo: "3,000,000", terms: "half upfront" }), price({ currency: "USD", amount: "5,000" }),
    price({ currency: "GHS", amount: "5,000", upTo: "6,000" }), price({ amount: "200,000", terms: "a month" }), price({ amount: "200,000", terms: "a" }), price({ amount: "200,000", terms: "as agreed" }), price({ amount: "3,000,000", terms: "before VAT" }),
    price({ amount: "1,600,000", terms: "to be paid in two parts" }), price({ amount: "1", terms: ", odd" }), price({ amount: "1", terms: " x " }), price({ amount: "1", terms: "one\ntwo" }), price({ amount: "5.", terms: "x" }), price({ amount: "1,600.50" }),
    // Not finished yet, but nothing typed may be lost.
    price({ terms: "half upfront" }), price({ terms: "a month" }), price({ upTo: "3,000,000" }), price({ upTo: "3,000,000", terms: "x" }), price({ currency: "USD" }), price({ currency: "KES", terms: "x" }), NO_PRICE,
  ]
  it("reads back exactly what was written", () => { for (const p of all) expect(splitPrice(writePrice(p)), writePrice(p)).toEqual(p) })
  it("is the line people know", () => {
    expect(all.slice(0, 9).map(writePrice)).toEqual(["₦1,600,000, half upfront and half when it goes live", "₦1,600,000", "₦2,000,000 to ₦3,000,000, half upfront", "$5,000", "GHS 5,000 to GHS 6,000", "₦200,000 a month", "₦200,000 a", "₦200,000, as agreed", "₦3,000,000 before VAT"])
  })
  it("is not found in any other text", () => { for (const t of ["1,600,000", "₦1.6m", "₦5 to $6", "₦5 cash", "about ₦5", "N500", "₦1600", "₦2,400,00"]) expect(splitPrice(t), t).toBeNull() })
})

describe("a price in people's own words", () => {
  it.each<[string, string]>([
    ["₦1.6m, half upfront", "₦1,600,000, half upfront"], ["N1.6 million", "₦1,600,000"], ["N2,850,000, half upfront and half when it goes live", "₦2,850,000, half upfront and half when it goes live"], ["=N=1,600,000", "₦1,600,000"], ["#500,000", "₦500,000"],
    ["1,600,000 naira", "₦1,600,000"], ["Naira 12,000,000", "₦12,000,000"], ["NGN 2,400,000, half upfront", "₦2,400,000, half upfront"], ["NGN 1600000", "₦1,600,000"], ["₦1,650,000: half to start, half when it goes live", "₦1,650,000, half to start, half when it goes live"],
    ["₦1.600.000", "₦1,600,000"], ["₦12 000 000", "₦12,000,000"], ["₦12 mil", "₦12,000,000"], ["₦850k", "₦850,000"], ["Total: ₦500,000.", "₦500,000"], ["₦200k a month", "₦200,000 a month"], ["₦3m before VAT", "₦3,000,000 before VAT"],
    ["between ₦2m and ₦3m", "₦2,000,000 to ₦3,000,000"], ["₦2-3m", "₦2,000,000 to ₦3,000,000"], ["₦500k-₦700k", "₦500,000 to ₦700,000"], ["₦500,000 – ₦2m, half now", "₦500,000 to ₦2,000,000, half now"], ["from ₦2m to ₦3m", "₦2,000,000 to ₦3,000,000"], ["$5,000 to $6,500", "$5,000 to $6,500"],
    ["₦1,200,000 -50% upfront", "₦1,200,000, 50% upfront"], ["₦900,000 to 3 branches", "₦900,000, to 3 branches"], ["₦900,000 and ₦100,000 for hosting", "₦900,000, and ₦100,000 for hosting"], ["$5,000", "$5,000"], ["5000 US dollars", "$5,000"], ["GH₵5,000", "GHS 5,000"], ["KSh 40,000", "KES 40,000"], ["r5,000", "ZAR 5,000"], ["£1,200.50", "£1,200.50"],
    ["₦4,000,000, 3 payments", "₦4,000,000, 3 payments"], ["₦0", "₦0"], ["₦200k/month", "₦200,000 per month"], ["₦1600000", "₦1,600,000"], ["₦900,000 or less", "₦900,000, or less"],
  ])("%j is %j", (text, line) => { expect(tidyPrice(text)).toBe(line); expect(tidyPrice(line)).toBe(line) })
  it.each(["about ₦2m", "from ₦500,000", "3 payments of ₦4,000,000", "-₦500,000", "To be agreed", "five hundred thousand naira", "₦5,000 or $4", "₦5,000 or ₦4,000", "₦5,000/₦4,000", "₦5 to $6", "₦2,400,00", "₦1.2.3", "50% of ₦4,000,000", "2,400,000", "Free pilot", "Setup ₦500,000, then ₦150,000 a month", ""])("%j is left for a person", (text) => expect(readPrice(text)).toBeNull())
  it("uses the currency of the form only when none is named", () => {
    expect(readPrice("2,400,000, half now", "NGN")).toEqual(price({ amount: "2,400,000", terms: "half now" }))
    expect(readPrice("$5,000", "NGN")?.currency).toBe("USD")
  })
  it("never loses what it cannot read", () => expect(priceFields("To be agreed after discovery")).toEqual(price({ terms: "To be agreed after discovery" })))
})

describe("what is wrong with a price", () => {
  it.each<[Partial<Price>, string | null, RegExp | null]>([
    [{}, null, null], [{ amount: "0" }, null, null], [{ amount: "1,600,000", upTo: "2,000,000", terms: "half upfront" }, null, null],
    [{ terms: "half upfront" }, "amount", /Enter the amount/], [{ upTo: "5" }, "amount", /lower amount/], [{ amount: "." }, "amount", /in numbers/], [{ amount: "999,999,999,999" }, "amount", /too large/],
    [{ amount: "5", upTo: "5" }, "upTo", /higher/], [{ amount: "5", upTo: "4" }, "upTo", /higher/], [{ amount: "5", upTo: "999,999,999,999" }, "upTo", /too large/], [{ amount: "5", terms: "--" }, "terms", /in words/], [{ amount: "5", terms: "x".repeat(501) }, "terms", /500/],
  ])("%j", (some, at, why) => {
    const problem = priceProblem(price(some))
    expect(problem?.at ?? null).toBe(at)
    if (why) expect(problem!.why).toMatch(why)
  })
  it.each<[string, RegExp | null]>([
    ["₦1,000,000, plus ₦9,000,000", /more than the price/], ["₦1,000,000, $500 upfront", /not in the currency/],
    ["₦500", /very small amount/], ["₦1,000,000 to ₦20,000,000", /more than ten times/], ["₦2,000,000, 150% upfront", /above 100/],
    ["₦2,000,000 plus 7.5% VAT", null], ["₦2,000,000 plus VAT", null], ["₦2,000,000, ₦800,000 upfront", null], ["₦2,000,000, 100 days after signing", null],
  ])("points out what looks unusual: %s", (line, why) => { const odd = oddPrice(priceFields(line)); if (why) expect(odd).toMatch(why); else expect(odd).toBeNull() })
  it("knows the highest amount, for rules that depend on it", () => {
    expect([topOf(price({ amount: "1,000,000", upTo: "20,000,000" })), topOf(price({ amount: "5" })), topOf(NO_PRICE)]).toEqual([20_000_000, 5, null])
  })
})
