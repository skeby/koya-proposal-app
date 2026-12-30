import type { Metadata } from "next"
import Link from "next/link"
import { after } from "next/server"
import { PlusIcon } from "lucide-react"
import { SiteHeader } from "@/components/layout/site-header"
import { ProposalList, type Row } from "@/components/proposal/proposal-list"
import { Button } from "@/components/ui/button"
import { pageUser } from "@/lib/auth"
import { checkRecentEmails } from "@/lib/email/reports"
import { newestDeliveries, openFailure } from "@/lib/dashboard"
import { getAllDeliveries, listProposals, people } from "@/lib/data"
import { can } from "@/lib/permissions"
import { anyOf, waitingFor } from "@/lib/proposal/status"

export const metadata: Metadata = { title: "Proposals" }

export default async function ProposalsPage() {
  const me = await pageUser()
  // Nobody has to open the right page for a bounce to be noticed.
  after(checkRecentEmails)
  const [proposals, deliveries, names] = await Promise.all([listProposals(), getAllDeliveries(), people()])
  const newest = newestDeliveries(deliveries)
  const rows: Row[] = proposals.map((p) => ({
    id: p.id, company: p.company_name, client: p.client_name, status: p.status, owner: names[p.owner_id]?.full_name ?? "",
    updated: p.updated_at, submitted: p.submitted_at, waiting: waitingFor(p, me), failure: openFailure(p, newest.get(p.id))?.text ?? null,
    returned: Boolean(p.returned_at), with: anyOf(p.asked.map((a) => names[a]?.full_name ?? "someone who left")),
  }))
  // Whatever needs this person comes first; for approvers, the longest wait on top.
  rows.sort((a, b) => Number(b.waiting) - Number(a.waiting) ||
    (a.waiting && a.submitted && b.submitted ? a.submitted.localeCompare(b.submitted) : b.updated.localeCompare(a.updated)))
  const writes = can(me, "write_proposals")
  return (
    <>
      <SiteHeader title="Proposals">
        {writes && <Button asChild size="sm"><Link href="/proposals/new"><PlusIcon />New proposal</Link></Button>}
      </SiteHeader>
      <div className="flex-1 p-4 lg:p-6"><ProposalList rows={rows} writes={writes} everyone={can(me, "see_all_proposals")} /></div>
    </>
  )
}
