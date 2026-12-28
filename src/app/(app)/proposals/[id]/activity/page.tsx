import type { Metadata } from "next"
import { EventList } from "@/components/event-list"
import { ProposalActions } from "@/components/proposal/actions"
import { ProposalShell } from "@/components/proposal/shell"
import { pageUser } from "@/lib/auth"
import { getEvents, getProposal, getSections, getSpend, people } from "@/lib/data"

export const metadata: Metadata = { title: "Activity" }

export default async function ProposalActivityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [me, proposal] = await Promise.all([pageUser(), getProposal(id)])
  const [events, names, sections, spend] = await Promise.all([getEvents(id), people(), getSections(id), getSpend(id)])
  const mine = proposal.owner_id === me.id && me.role === "salesperson"
  return (
    <ProposalShell proposal={proposal} tab="activity"
      actions={<ProposalActions proposal={proposal} mine={mine} role={me.role} written={Object.keys(sections).length === 6} page="activity" />}>
      <div className="mx-auto grid max-w-4xl gap-4">
        <p className="text-muted-foreground text-sm">
          {spend.calls ? `Claude was called ${spend.calls} ${spend.calls === 1 ? "time" : "times"} for this proposal, at a cost of $${spend.cost.toFixed(4)}.` : "Claude has not been called for this proposal yet."}
        </p>
        <EventList events={events} names={Object.fromEntries(Object.values(names).map((p) => [p.id, p.full_name]))} />
      </div>
    </ProposalShell>
  )
}
