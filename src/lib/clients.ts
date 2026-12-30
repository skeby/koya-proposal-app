import type { Client, Status } from "@/lib/types"

type Who = { client_email: string; company_name: string }
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
/** "ADIRE  House Ltd." and "Adire House" are the same company. Only for pointing things out, never for deciding who may be emailed. */
const loose = (company: string) => company.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/ (?:ltd|limited|plc|inc|llc|nig|nigeria)(?: (?:ltd|limited|plc))?$/, "")
export const sameCompany = (a: string, b: string) => loose(a) !== "" && loose(a) === loose(b)

/** The saved client this is, if there is one. One address can belong to several companies, so both have to match. */
export const savedClient = <C extends Pick<Client, "email" | "company_name">>(clients: C[], who: Who): C | undefined =>
  clients.find((c) => same(c.email, who.client_email) && same(c.company_name, who.company_name))

/** Other addresses saved for the same company. A new one next to these may be a typing mistake. */
export const otherAddresses = (clients: Pick<Client, "email" | "company_name">[], who: Who): string[] =>
  clients.filter((c) => sameCompany(c.company_name, who.company_name) && !same(c.email, who.client_email)).map((c) => c.email)

/** A proposal in short, for pointing out that there is one already. */
export type Known = { id: string; company: string; email: string; status: Status; updated: string }

/** Proposals for the same client: the same company, however it is typed. Newest first, and those not sent yet before the rest. */
export const sameClient = <K extends Known>(known: K[], who: Who): K[] =>
  known.filter((k) => sameCompany(k.company, who.company_name))
    .sort((a, b) => Number(a.status === "sent") - Number(b.status === "sent") || b.updated.localeCompare(a.updated))
