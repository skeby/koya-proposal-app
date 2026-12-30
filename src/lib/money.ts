/** An amount in one currency. `in` is its sign, such as "₦" or "GHS". Null: proposals without a clear price, which are only counted. */
export type Sum = { in: string | null; n: number; sum: number | null }

const signed = (mark: string, number: string) => (mark.length > 1 ? `${mark} ${number}` : mark + number)
/** ₦5,300,000 */
export const full = (mark: string, n: number) => signed(mark, n.toLocaleString("en", { maximumFractionDigits: 2 }))
/** ₦5.3m. In full below ten thousand. */
export function short(mark: string, n: number): string {
  if (n < 10_000) return full(mark, n)
  // From 999,950 on, one decimal would round to "1,000k".
  const [size, unit] = n >= 999_950_000 ? [1e9, "bn"] : n >= 999_950 ? [1e6, "m"] : [1e3, "k"]
  return signed(mark, `${(n / size).toLocaleString("en", { maximumFractionDigits: 1 })}${unit}`)
}

/** Adds up what is in the same currency. Nothing is converted: a rate changes every day, and nobody agreed on one. */
export function addUp(sums: Sum[]): Sum[] {
  const all = new Map<string | null, Sum>()
  for (const s of sums) {
    const have = all.get(s.in)
    all.set(s.in, { in: s.in, n: (have?.n ?? 0) + s.n, sum: s.in === null ? null : (have?.sum ?? 0) + (s.sum ?? 0) })
  }
  return [...all.values()].sort((a, b) => b.n - a.n)
}
/** The currency that most proposals use. It is the large number in every step, so that the steps can be compared. */
export const mainCurrency = (sums: Sum[]): string => addUp(sums).find((s) => s.in !== null)?.in ?? "₦"

/** What a step shows: the large amount, the other currencies in words, and how many have no price. `main` is left out if none is in it. */
export function worthOf(sums: Sum[], main: string): { big: { in: string; sum: number } | null; others: string; unpriced: number } {
  const added = addUp(sums), money = added.filter((s): s is Sum & { in: string; sum: number } => s.in !== null)
  const big = money.find((s) => s.in === main) ?? money[0] ?? null
  const [first, second, ...more] = money.filter((s) => s !== big).map((s) => short(s.in, s.sum))
  return {
    big, unpriced: added.find((s) => s.in === null)?.n ?? 0,
    others: !first ? "" : !second ? `+ ${first}` : more.length ? `+ ${first} and ${more.length + 1} more currencies` : `+ ${first} and ${second}`,
  }
}

/** Every currency in full: "₦59,900,000 and $4,000,000". The main one stands first. */
export const inFull = (sums: Sum[], main: string) =>
  addUp(sums).filter((s) => s.in !== null).sort((a, b) => Number(b.in === main) - Number(a.in === main)).map((s) => full(s.in!, s.sum ?? 0)).join(" and ")
