import { ask, type Page } from "@/lib/ask"

export type Person = { id: string; name: string }
/** Someone who can approve. The address is null for those who may not see the team. */
export type Approver = Person & { email: string | null }

export const askApprovers = (text: string, skip: number, signal?: AbortSignal) => ask<Page<Approver>>("/approval-flow/people", { text, skip }, signal)

/** "Ada, Femi and 12 others", from the first page of a list. */
export function peopleInWords({ total, rows }: Page<Person>): string {
  const names = total > 3 ? [...rows.slice(0, 2).map((p) => p.name), `${total - 2} others`] : rows.map((p) => p.name)
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
}
