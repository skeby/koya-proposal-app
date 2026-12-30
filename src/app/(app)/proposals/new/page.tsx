import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { NewProposal } from "@/components/proposal/new-proposal"
import { pageUser } from "@/lib/auth"
import { getClients, knownProposals } from "@/lib/data"
import { can } from "@/lib/permissions"
import { today } from "@/lib/today"

export const metadata: Metadata = { title: "New proposal" }

export default async function NewProposalPage({ searchParams }: { searchParams: Promise<{ client?: string | string[] }> }) {
  const [{ client }, me] = await Promise.all([searchParams, pageUser()])
  if (!can(me, "write_proposals")) redirect("/dashboard")
  const [clients, known] = await Promise.all([getClients(), knownProposals()])
  return <NewProposal me={me.id} salesperson={me.full_name} today={today()} clients={clients} known={known} picked={clients.find((c) => c.id === client) ?? null} />
}
