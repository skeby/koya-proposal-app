import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { EventList } from "@/components/event-list"
import { Pager } from "@/components/pager"
import { ProposalActions } from "@/components/proposal/actions"
import { ProposalShell } from "@/components/proposal/shell"
import { pageUser } from "@/lib/auth"
import { approvalState, getEvents, getProposal, getSections, getSpend } from "@/lib/data"
import { pageNumber } from "@/lib/pages"
import { can, onProposal } from "@/lib/permissions"

export const metadata: Metadata = { title: "Activity" }

export default async function ProposalActivityPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ page?: string | string[] }> }) {
  const { id } = await params
  const page = pageNumber((await searchParams).page), path = `/proposals/${id}/activity`
  const [me, proposal] = await Promise.all([pageUser(), getProposal(id)])
  const [events, sections, spend] = await Promise.all([getEvents({ page, proposal: id }), getSections(id), getSpend(id)])
  if (!events) redirect(path)
  const { mine } = onProposal(me, proposal), decides = Boolean((await approvalState(id))?.can.includes(me.id))
  return (
    <ProposalShell proposal={proposal} tab="activity"
      actions={<ProposalActions proposal={proposal} mine={mine} decides={decides} written={Object.keys(sections).length === 6} page="activity" />}>
      <div className="grid gap-4">
        <p className="text-muted-foreground text-sm">
          {spend.calls ? `Writing and checking this proposal cost $${spend.cost.toFixed(4)}, in ${spend.calls} ${spend.calls === 1 ? "call" : "calls"}.` : "Nothing has been written for this proposal yet."}
        </p>
        <EventList events={events.rows} technical={can(me, "run_drills")} />
        <Pager page={page} total={events.total} path={path} />
      </div>
    </ProposalShell>
  )
}
