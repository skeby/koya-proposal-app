import type { Client } from "@/lib/types"

type Who = { client_email: string; company_name: string }
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** The saved client this is, if there is one. One address can belong to several companies, so both have to match. */
export const savedClient = <C extends Pick<Client, "email" | "company_name">>(clients: C[], who: Who): C | undefined =>
  clients.find((c) => same(c.email, who.client_email) && same(c.company_name, who.company_name))

/** Other addresses saved for the same company. A new one next to these may be a typing mistake. */
export const otherAddresses = (clients: Pick<Client, "email" | "company_name">[], who: Who): string[] =>
  clients.filter((c) => same(c.company_name, who.company_name) && !same(c.email, who.client_email)).map((c) => c.email)
