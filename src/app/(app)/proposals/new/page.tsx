import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { NewProposal } from "@/components/proposal/new-proposal"
import { pageUser } from "@/lib/auth"
import { findClients, getClient } from "@/lib/data"
import { can } from "@/lib/permissions"
import { today } from "@/lib/today"

export const metadata: Metadata = { title: "New proposal" }

export default async function NewProposalPage({ searchParams }: { searchParams: Promise<{ client?: string | string[] }> }) {
  const [{ client }, me] = await Promise.all([searchParams, pageUser()])
  if (!can(me, "write_proposals")) redirect("/dashboard")
  const [clients, picked] = await Promise.all([findClients(""), typeof client === "string" ? getClient(client) : null])
  return <NewProposal me={me.id} salesperson={me.full_name} today={today()} clients={clients} picked={picked} />
}
