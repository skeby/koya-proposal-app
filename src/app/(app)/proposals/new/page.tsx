import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { SiteHeader } from "@/components/layout/site-header"
import { IntakeForm } from "@/components/proposal/intake-form"
import { pageUser } from "@/lib/auth"
import { getRecipients } from "@/lib/data"
import { today } from "@/lib/today"

export const metadata: Metadata = { title: "New proposal" }

export default async function NewProposalPage() {
  const me = await pageUser()
  if (me.role !== "salesperson") redirect("/proposals")
  const allowed = (await getRecipients()).map((r) => r.email)
  return (
    <>
      <SiteHeader title="New proposal" />
      <div className="mx-auto w-full max-w-3xl flex-1 p-4 pb-0 lg:p-6 lg:pb-0"><IntakeForm me={me.id} salesperson={me.full_name} today={today()} allowed={allowed} /></div>
    </>
  )
}
