import type { Client, Status } from "@/lib/types"

/** The longest text that is searched for. */
export const MOST_TEXT = 100
/** One page of clients, and how many there are in all. */
export type ClientPage = { total: number; rows: (Client & { /** Who saved them. */ by: string })[] }
/** A proposal in short, for pointing out that there is one already. */
export type Known = { id: string; company: string; status: Status; updated: string; owner: string }
/**
 * What is known about a client. If they are not saved, `others` are addresses saved for the same company: a new one next to them may
 * be a typing mistake. `same` are the first five proposals for the company, those not sent yet first, and `known` is how many there are.
 */
export type ClientCheck = { saved: boolean; others: string[]; known: number; same: Known[] }

/** The Clients page for a search. */
export const clientsPath = (text: string) => (text ? `/clients?${new URLSearchParams({ q: text })}` : "/clients")

/** Asks the app something while a person types. Null if there is no answer, or if it is not needed any more. */
async function ask<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T | null> {
  try {
    const answer = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), redirect: "manual", cache: "no-store", signal })
    return answer.ok ? ((await answer.json()) as T) : null
  } catch {
    return null
  }
}
export const askClients = (text: string, skip: number, signal?: AbortSignal) => ask<ClientPage>("/clients/find", { text, skip }, signal)
export const askAboutClient = (email: string, company: string, except: string | null, signal?: AbortSignal) => ask<ClientCheck>("/clients/check", { email, company, except }, signal)

