import { ask, type Page } from "@/lib/ask"
import type { Client, Status } from "@/lib/types"

/** One page of clients, and how many there are in all. */
export type ClientPage = Page<Client & { /** Who saved them. */ by: string }>
/** A proposal in short, for pointing out that there is one already. */
export type Known = { id: string; company: string; status: Status; updated: string; owner: string }
/**
 * What is known about a client. If they are not saved, `others` are addresses saved for the same company: a new one next to them may
 * be a typing mistake. `same` are the first five proposals for the company, those not sent yet first, and `known` is how many there are.
 */
export type ClientCheck = { saved: boolean; others: string[]; known: number; same: Known[] }

export const askClients = (text: string, skip: number, signal?: AbortSignal) => ask<ClientPage>("/clients/find", { text, skip }, signal)
export const askAboutClient = (email: string, company: string, except: string | null, signal?: AbortSignal) => ask<ClientCheck>("/clients/check", { email, company, except }, signal)

