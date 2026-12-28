import type { Metadata } from "next"
import Link from "next/link"
import { after } from "next/server"
import { CircleAlertIcon, CircleCheckIcon, ClockIcon, FileTextIcon, MessageSquareIcon, PlusIcon } from "lucide-react"
import { SiteHeader } from "@/components/layout/site-header"
import { Ago } from "@/components/time"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { pageUser } from "@/lib/auth"
import { byStage, sentLately, stepFor, type Step } from "@/lib/dashboard"
import { getAllDeliveries, getDaySpend, getRequestedChanges, listProposals, people } from "@/lib/data"
import { checkRecentEmails } from "@/lib/email/reports"
import { STATUS } from "@/lib/proposal/status"
import type { Delivery } from "@/lib/types"
import { cn } from "@/lib/utils"

export const metadata: Metadata = { title: "Dashboard" }

const ICON = {
  decide: { Icon: ClockIcon, tone: "text-warning", label: "Waiting" }, send: { Icon: CircleCheckIcon, tone: "text-success", label: "Approved" },
  change: { Icon: MessageSquareIcon, tone: "text-warning", label: "Changes requested" }, fix: { Icon: CircleAlertIcon, tone: "text-destructive", label: "Failed" },
}
const SHOWN = 8

export default async function DashboardPage() {
  const me = await pageUser()
  // People land here, so this is where a bounce gets noticed.
  after(checkRecentEmails)
  const approver = me.role === "approver"
  const [proposals, deliveries, names, comments, spend] = await Promise.all([
    listProposals(), getAllDeliveries(), people(), approver ? {} as Record<string, string> : getRequestedChanges(), approver ? getDaySpend() : null,
  ])
  const newest = new Map<string, Delivery>()
  for (const d of deliveries) if (!newest.has(d.proposal_id)) newest.set(d.proposal_id, d)

  const steps = proposals.flatMap((p) => stepFor(p, me.role, newest.get(p.id), { comment: comments[p.id], owner: names[p.owner_id]?.full_name }) ?? [])
  const of = (kind: Step["kind"]) => steps.filter((s) => s.kind === kind)
  const oldestFirst = (a: { at: string }, b: { at: string }) => a.at.localeCompare(b.at)
  const waiting = proposals.filter((p) => p.status === "in_review").map((p) => ({ id: p.id, company: p.company_name, at: p.submitted_at ?? p.updated_at })).sort(oldestFirst)
  const sent = sentLately(deliveries)

  const header = (
    <SiteHeader title="Dashboard">{!approver && <Button asChild size="sm"><Link href="/proposals/new"><PlusIcon />New proposal</Link></Button>}</SiteHeader>
  )
  if (!proposals.length) {
    return (
      <>
        {header}
        <div className="flex-1 p-4 lg:p-6">
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon"><FileTextIcon /></EmptyMedia>
              <EmptyTitle>{approver ? "Nothing to approve yet" : "No proposals yet"}</EmptyTitle>
              <EmptyDescription>{approver ? "When a salesperson sends a proposal for approval, it shows up here." : "Add the notes from a client call and Claude writes the first draft."}</EmptyDescription>
            </EmptyHeader>
            {!approver && <EmptyContent><Button asChild><Link href="/proposals/new">New proposal</Link></Button></EmptyContent>}
          </Empty>
        </div>
      </>
    )
  }

  const oldest = waiting[0] && <>The oldest was sent <Ago at={waiting[0].at} /></>
  const parts = [[of("send").length, "to send"], [of("change").length, "to change"], [of("fix").length, "to fix"]].filter(([n]) => n).map(([n, what]) => `${n} ${what}`).join(", ")
  const lately = { label: "Sent in the last 30 days", value: String(sent.sent), note: sent.sent ? `${sent.delivered} confirmed as delivered` : "None yet" }
  const stats: { label: string; value: string; note: React.ReactNode }[] = approver ? [
    { label: "Waiting for your decision", value: String(waiting.length), note: oldest ?? "Nothing is waiting" },
    { label: "Open failures", value: String(of("fix").length), note: of("fix").length ? "Listed below" : "Nothing needs fixing" },
    lately,
    { label: "Claude cost, last 24 hours", value: `$${spend!.cost.toFixed(2)}`, note: `Of the $5.00 limit, with ${spend!.calls} of 200 calls` },
  ] : [
    { label: "Needs you now", value: String(steps.length), note: parts || "Nothing right now" },
    { label: "Waiting for approval", value: String(waiting.length), note: oldest ?? "Nothing is waiting" },
    lately,
  ]
  const stages = byStage(proposals)
  const most = Math.max(...stages.map((s) => s.count))

  return (
    <>
      {header}
      <div className="grid flex-1 content-start gap-10 p-4 lg:p-6">
        <dl className={cn("grid grid-cols-2 gap-x-6 gap-y-8", approver ? "xl:grid-cols-4" : "sm:grid-cols-3")}>
          {stats.map((s, i) => (
            <div key={s.label} className={cn("flex flex-col gap-1", i > 0 && (approver ? "even:border-l even:pl-6 xl:border-l xl:pl-6" : "max-sm:even:border-l max-sm:even:pl-6 sm:border-l sm:pl-6"))}>
              <dt className="text-muted-foreground text-sm">{s.label}</dt>
              <dd className="text-3xl font-semibold tracking-tight tabular-nums">{s.value}</dd>
              <dd className="text-muted-foreground text-sm">{s.note}</dd>
            </div>
          ))}
        </dl>
        <div className="grid items-start gap-x-12 gap-y-10 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="grid min-w-0 gap-8">
            {approver ? (
              <>
                <Steps title="Waiting for your decision" steps={of("decide").sort(oldestFirst)} empty="Nothing is waiting for you." />
                {of("fix").length > 0 && <Steps title="Open failures" steps={of("fix")} />}
              </>
            ) : (
              <>
                <Steps title="What to do next" steps={[...of("fix"), ...of("change"), ...of("send")]} empty="Nothing needs you right now." />
                {waiting.length > 0 && (
                  <section className="grid gap-3"><h2 className="font-semibold">With the approver</h2>
                    <ul className="divide-y rounded-lg border">
                      {waiting.slice(0, SHOWN).map((w) => (
                        <li key={w.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-4 py-3 text-sm">
                          <Link href={`/proposals/${w.id}`} className="min-w-0 font-medium [overflow-wrap:anywhere] hover:underline">{w.company}</Link><span className="text-muted-foreground">Sent for approval <Ago at={w.at} /></span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </>
            )}
          </div>
          <section className="grid gap-4"><h2 className="font-semibold">{proposals.length === 200 ? "The latest 200 proposals" : proposals.length === 1 ? "1 proposal" : `All ${proposals.length} proposals`} by stage</h2>
            <ul className="grid gap-3 text-sm">
              {stages.map((s) => (
                <li key={s.status} className="grid grid-cols-[7.5rem_minmax(0,1fr)_1.5rem] items-center gap-3">
                  <span>{STATUS[s.status].label}</span>
                  <span aria-hidden className="h-2.5">{s.count > 0 && <span className={cn("block h-full rounded-r-sm", s.status === "delivery_failed" || s.status === "sending" ? "bg-destructive" : s.status === "sent" ? "bg-foreground" : "bg-muted-foreground/70")} style={{ width: `${Math.max(4, (s.count / most) * 100)}%` }} />}</span>
                  <span className="text-right tabular-nums">{s.count}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </>
  )
}

function Steps({ title, steps, empty }: { title: string; steps: Step[]; empty?: string }) {
  return (
    <section className="grid gap-3"><h2 className="font-semibold">{title}</h2>
      {steps.length === 0 ? <p className="text-muted-foreground rounded-lg border border-dashed p-4 text-sm">{empty}</p> : (
        <ul className="divide-y rounded-lg border">
          {steps.slice(0, SHOWN).map((s) => {
            const { Icon, tone, label } = ICON[s.kind]
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3">
                <Icon className={cn("size-4.5 shrink-0", tone)} aria-label={label} />
                <div className="min-w-0 flex-1 basis-60 text-sm">
                  <p className="flex flex-wrap items-baseline gap-x-2"><span className="font-medium [overflow-wrap:anywhere]">{s.company}</span><span className="text-muted-foreground text-xs"><Ago at={s.at} /></span></p>
                  <p className="text-muted-foreground line-clamp-3 [overflow-wrap:anywhere]">{s.text}</p>
                </div>
                <Button asChild size="sm" variant="outline"><Link href={s.href}>{s.action}<span className="sr-only">: {s.company}</span></Link></Button>
              </li>
            )
          })}
        </ul>
      )}
      {steps.length > SHOWN && <Link href="/proposals" className="text-muted-foreground hover:text-foreground justify-self-start text-sm underline underline-offset-4">See all {steps.length}</Link>}
    </section>
  )
}
