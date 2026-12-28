import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { NewProposal } from "@/components/proposal/new-proposal"
import { pageUser } from "@/lib/auth"
import { getRecipients } from "@/lib/data"
import { today } from "@/lib/today"

export const metadata: Metadata = { title: "New proposal" }

export default async function NewProposalPage() {
  const me = await pageUser()
  if (me.role !== "salesperson") redirect("/dashboard")
  const allowed = (await getRecipients()).map((r) => r.email)
  return <NewProposal me={me.id} salesperson={me.full_name} today={today()} allowed={allowed} />
}
