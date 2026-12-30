import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { Drills } from "@/components/drills"
import { EventList } from "@/components/event-list"
import { SiteHeader } from "@/components/layout/site-header"
import { ListSkeleton } from "@/components/loading"
import { Pager } from "@/components/pager"
import { SearchBox } from "@/components/search-box"
import { Switch, SwitchBody, SwitchLink } from "@/components/switch"
import { buttonVariants } from "@/components/ui/button"
import { pageUser } from "@/lib/auth"
import { getDaySpend, getDrills, getEvents } from "@/lib/data"
import { DAY_LIMIT } from "@/lib/limits"
import { pageNumber, pathWith, searchText } from "@/lib/pages"
import { can } from "@/lib/permissions"

export const metadata: Metadata = { title: "Activity" }

export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ page?: string | string[]; show?: string | string[]; q?: string | string[] }> }) {
  const query = await searchParams
  const page = pageNumber(query.page), failures = query.show === "failures", text = searchText(query.q)
  const path = (only: boolean) => pathWith("/activity", { show: only ? "failures" : undefined, q: text })
  const me = await pageUser()
  const drills = can(me, "run_drills")
  const [events, on, spend] = await Promise.all([getEvents({ page, failures, text }), drills ? getDrills() : [], drills ? getDaySpend() : null])
  // Past the last page, for example from an old link.
  if (!events) redirect(path(failures))
  return (
    <>
      <SiteHeader title="Activity">{drills && <Drills on={on} />}</SiteHeader>
      <Switch><div className="grid flex-1 content-start gap-4 p-4 lg:p-6">
        <p className="text-muted-foreground text-sm">{can(me, "see_all_proposals") ? "Every change to all proposals and clients, newest first." : "Every change to your proposals, newest first."} Times are in Lagos.
          {spend && ` Writing cost $${spend.cost.toFixed(2)} in the last 24 hours, of the $${DAY_LIMIT.dollars.toFixed(2)} limit, with ${spend.calls} of ${DAY_LIMIT.calls} calls.`}</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <SearchBox text={text} path="/activity" keep={failures ? { show: "failures" } : {}} label="Search the activity" placeholder="Search by client, person or what happened" />
          <p role="status" className="text-muted-foreground text-sm empty:hidden">{text && `${events.total.toLocaleString("en")} found`}</p>
          <nav aria-label="Filter" className="ml-auto flex gap-1">
            {[{ label: "All", href: path(false), on: !failures }, { label: "Failures", href: path(true), on: failures }].map((f) => (
              <SwitchLink key={f.label} href={f.href} on={f.on} current="true" classOn={buttonVariants({ size: "sm", variant: "secondary" })} classOff={buttonVariants({ size: "sm", variant: "ghost" })}>{f.label}</SwitchLink>
            ))}
          </nav>
        </div>
        <SwitchBody fallback={<ListSkeleton />}><EventList events={events.rows} technical={drills} companies empty={text ? (failures ? "No failure matches." : "Nothing matches. Try part of the client's name, a person or what happened, such as \"approved\".") : failures ? "No failures." : undefined} /></SwitchBody>
        <Pager page={page} total={events.total} path="/activity" keep={{ ...(failures && { show: "failures" }), ...(text && { q: text }) }} />
      </div></Switch>
    </>
  )
}
