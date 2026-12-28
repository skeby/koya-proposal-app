import type { Metadata } from "next"
import { EventList } from "@/components/event-list"
import { SiteHeader } from "@/components/layout/site-header"
import { pageUser } from "@/lib/auth"
import { getEvents, listProposals, people } from "@/lib/data"

export const metadata: Metadata = { title: "Activity" }

export default async function ActivityPage() {
  const me = await pageUser()
  const [events, names, proposals] = await Promise.all([getEvents(), people(), listProposals()])
  return (
    <>
      <SiteHeader title="Activity" />
      <div className="mx-auto grid w-full max-w-4xl flex-1 content-start gap-4 p-4 lg:p-6">
        <p className="text-muted-foreground text-sm">{me.role === "approver" ? "The latest 200 changes across all proposals and settings." : "The latest 200 changes to your proposals."} Times are in Lagos.</p>
        <EventList events={events} names={Object.fromEntries(Object.values(names).map((p) => [p.id, p.full_name]))}
          companies={Object.fromEntries(proposals.map((p) => [p.id, p.company_name]))} />
      </div>
    </>
  )
}
