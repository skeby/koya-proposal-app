/** How many rows a page of a list holds. */
export const PAGE_SIZE = 20

/** The page number in the address. Anything that is not a whole number from 1 up means the first page. */
export function pageNumber(value: string | string[] | undefined): number {
  const n = Number(Array.isArray(value) ? value[0] : value)
  return Number.isSafeInteger(n) && n >= 1 && n <= 100_000 ? n : 1
}

/** The first page, the last page, and the ones around the current page. A null is a gap. */
export function pageLinks(page: number, pages: number): (number | null)[] {
  const near = [1, page - 1, page, page + 1, pages].filter((n) => n >= 1 && n <= pages)
  const shown = [...new Set(near)].sort((a, b) => a - b)
  return shown.flatMap((n, i) => {
    const gap = i ? n - shown[i - 1] : 1
    // A gap of a single page shows that page.
    return gap === 1 ? [n] : gap === 2 ? [n - 1, n] : [null, n]
  })
}
