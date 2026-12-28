import { describe, expect, it } from "vitest"
import { pageLinks, pageNumber } from "@/lib/pages"

describe("pages of a list", () => {
  it("reads the page from the address, and takes anything odd as the first page", () => {
    expect(["3", undefined, "0", "-2", "1.5", "abc", "", "1e99", ["4", "5"]].map((v) => pageNumber(v as string))).toEqual([3, 1, 1, 1, 1, 1, 1, 1, 4])
  })
  it("shows the ends and the pages around the current one", () => {
    expect(pageLinks(1, 2)).toEqual([1, 2])
    expect(pageLinks(1, 9)).toEqual([1, 2, null, 9])
    expect(pageLinks(4, 9)).toEqual([1, 2, 3, 4, 5, null, 9])
    expect(pageLinks(5, 9)).toEqual([1, null, 4, 5, 6, null, 9])
    expect(pageLinks(9, 9)).toEqual([1, null, 8, 9])
  })
})
