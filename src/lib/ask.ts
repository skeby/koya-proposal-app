/** One page of a list, and how many there are in all. */
export type Page<T> = { total: number; rows: T[] }

/** Asks the app something while a person types. Null if there is no answer, or if it is not needed any more. */
export async function ask<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T | null> {
  try {
    const answer = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), redirect: "manual", cache: "no-store", signal })
    return answer.ok ? ((await answer.json()) as T) : null
  } catch {
    return null
  }
}
