import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { EventList } from "@/components/event-list"
import { SiteHeader } from "@/components/layout/site-header"
import { Pager } from "@/components/pager"
import { Button } from "@/components/ui/button"
import { pageUser } from "@/lib/auth"
import { getEvents, listProposals, people } from "@/lib/data"
import { pageNumber } from "@/lib/pages"

export const metadata: Metadata = { title: "Activity" }

export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ page?: string | string[]; show?: string | string[] }> }) {
  const query = await searchParams
  const page = pageNumber(query.page), failures = query.show === "failures"
  const me = await pageUser()
  const [events, names, proposals] = await Promise.all([getEvents({ page, failures }), people(), listProposals()])
  // Past the last page, for example from an old link.
  if (!events) redirect(failures ? "/activity?show=failures" : "/activity")
  return (
    <>
      <SiteHeader title="Activity" />
      <div className="grid flex-1 content-start gap-4 p-4 lg:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-muted-foreground text-sm">{me.role === "approver" ? "Every change to all proposals and settings, newest first." : "Every change to your proposals, newest first."} Times are in Lagos.</p>
          <nav aria-label="Filter" className="flex gap-1">
            {[{ label: "All", href: "/activity", on: !failures }, { label: "Failures", href: "/activity?show=failures", on: failures }].map((f) => (
              <Button key={f.label} asChild size="sm" variant={f.on ? "secondary" : "ghost"}><Link href={f.href} aria-current={f.on ? "true" : undefined}>{f.label}</Link></Button>
            ))}
          </nav>
        </div>
        <EventList events={events.rows} names={Object.fromEntries(Object.values(names).map((p) => [p.id, p.full_name]))}
          companies={Object.fromEntries(proposals.map((p) => [p.id, p.company_name]))} empty={failures ? "No failures." : undefined} />
        <Pager page={page} total={events.total} path="/activity" keep={failures ? { show: "failures" } : {}} />
      </div>
    </>
  )
}
