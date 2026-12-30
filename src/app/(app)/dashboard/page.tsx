import type { Metadata } from "next"
import Link from "next/link"
import { after } from "next/server"
import { BadgeCheckIcon, ClockIcon, FileSignatureIcon, MessageSquareWarningIcon, OctagonXIcon, PlusIcon } from "lucide-react"
import { SiteHeader } from "@/components/layout/site-header"
import { Ago } from "@/components/time"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { pageUser } from "@/lib/auth"
import { stepOf, type Kind, type Step } from "@/lib/dashboard"
import { getDashboard } from "@/lib/data"
import { watchDailyCheck } from "@/lib/daily"
import { checkRecentEmails } from "@/lib/email/reports"
import { DAY_LIMIT } from "@/lib/limits"
import { can } from "@/lib/permissions"
import { anyOf, stageOf, STATUS } from "@/lib/proposal/status"
import type { Status } from "@/lib/types"
import { cn } from "@/lib/utils"

export const metadata: Metadata = { title: "Dashboard" }

const ICON = {
  decide: { Icon: ClockIcon, tone: "text-warning", label: "Waiting" }, send: { Icon: BadgeCheckIcon, tone: "text-success", label: "Approved" },
  change: { Icon: MessageSquareWarningIcon, tone: "text-warning", label: "Changes requested" }, fix: { Icon: OctagonXIcon, tone: "text-destructive", label: "Failed" },
}
const SHOWN = 8
type Found = { total: number; oldest: string | null; steps: Step[] }

export default async function DashboardPage() {
  const me = await pageUser()
  // People land here, so this is where a bounce gets noticed.
  after(checkRecentEmails)
  after(watchDailyCheck)
  // Someone can do both jobs, so the page is put together from what they may do.
  const writes = can(me, "write_proposals"), approves = can(me, "approve_proposals"), everyone = can(me, "see_all_proposals")
  // The database counts, and gives back the first eight of each kind.
  const { total, status, steps, sent, spend } = await getDashboard()
  const found = (kind: Exclude<Kind, "waiting">): Found => ({ total: steps[kind]?.total ?? 0, oldest: steps[kind]?.oldest ?? null, steps: (steps[kind]?.rows ?? []).map((p) => stepOf(kind, p)) })
  const decide = found("decide"), failures = found("other"), fix = found("fix"), change = found("change"), send = found("send")
  const mine = { total: fix.total + change.total + send.total, steps: [...fix.steps, ...change.steps, ...send.steps] }
  const waiting = { total: steps.waiting?.total ?? 0, oldest: steps.waiting?.oldest ?? null, rows: (steps.waiting?.rows ?? []).map((p) => ({
    id: p.id, company: p.company_name, at: p.submitted_at ?? p.updated_at, who: `${p.asked.length ? `With ${anyOf(p.asked)}` : "Nobody can decide it now"}${stageOf(p, ", stage ")}`,
  })) }

  const header = (
    <SiteHeader title="Dashboard">{writes && <Button asChild size="sm"><Link href="/proposals/new"><PlusIcon />New proposal</Link></Button>}</SiteHeader>
  )
  if (!total) {
    return (
      <>
        {header}
        <div className="flex-1 p-4 lg:p-6">
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon"><FileSignatureIcon /></EmptyMedia>
              <EmptyTitle>{writes ? "No proposals yet" : "Nothing to approve yet"}</EmptyTitle>
              <EmptyDescription>{writes ? "Add the notes from a client call to get a first draft." : "When a salesperson sends a proposal for approval, it shows up here."}</EmptyDescription>
            </EmptyHeader>
            {writes && <EmptyContent><Button asChild><Link href="/proposals/new">New proposal</Link></Button></EmptyContent>}
          </Empty>
        </div>
      </>
    )
  }

  const since = (at: string | null) => (at ? <>The oldest was sent <Ago at={at} /></> : "Nothing is waiting")
  const parts = [[send.total, "to send"], [change.total, "to change"], [fix.total, "to fix"]].filter(([n]) => n).map(([n, what]) => `${n} ${what}`).join(", ")
  const stats: { label: string; value: string; note: React.ReactNode }[] = [
    ...(approves ? [{ label: "Waiting for your decision", value: String(decide.total), note: since(decide.oldest) }] : []),
    ...(writes ? [{ label: approves ? "Your own proposals to act on" : "Needs you now", value: String(mine.total), note: parts || "Nothing right now" }] : []),
    ...(writes && !approves ? [{ label: "Waiting for approval", value: String(waiting.total), note: since(waiting.oldest) }] : []),
    ...(everyone && !writes ? [{ label: "Open failures", value: String(failures.total), note: failures.total ? "Listed below" : "Nothing needs fixing" }] : []),
    { label: "Sent in the last 30 days", value: String(sent.sent), note: sent.sent ? `${sent.delivered} confirmed as delivered` : "None yet" },
    ...(spend ? [{ label: "Writing cost, last 24 hours", value: `$${spend.cost.toFixed(2)}`, note: `Of the $${DAY_LIMIT.dollars.toFixed(2)} limit, with ${spend.calls} of ${DAY_LIMIT.calls} calls` }] : []),
  ]
  // Sending lasts seconds, so it is only listed when something is there.
  const stages = (Object.keys(STATUS) as Status[]).map((key) => ({ status: key, count: status[key] ?? 0 })).filter((s) => s.count || s.status !== "sending")
  const most = Math.max(...stages.map((s) => s.count))

  return (
    <>
      {header}
      <div className="grid flex-1 content-start gap-10 p-4 lg:p-6">
        <dl className={cn("grid grid-cols-2 gap-x-6 gap-y-8", stats.length === 4 ? "xl:grid-cols-4" : "sm:grid-cols-3")}>
          {stats.map((s, i) => (
            <div key={s.label} className={cn("flex flex-col gap-1", i > 0 && (stats.length === 4 ? "even:border-l even:pl-6 xl:border-l xl:pl-6" : "max-sm:even:border-l max-sm:even:pl-6 sm:border-l sm:pl-6"))}>
              <dt className="text-muted-foreground text-sm">{s.label}</dt>
              <dd className="text-3xl font-semibold tracking-tight tabular-nums">{s.value}</dd>
              <dd className="text-muted-foreground text-sm">{s.note}</dd>
            </div>
          ))}
        </dl>
        <div className="grid items-start gap-x-12 gap-y-10 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="grid min-w-0 gap-8">
            {approves && <Steps title="Waiting for your decision" found={decide} empty="Nothing is waiting for you." />}
            {writes && <Steps title={approves ? "Your own proposals" : "What to do next"} found={mine} empty="Nothing needs you right now." />}
            {failures.total > 0 && <Steps title={writes ? "Other people's failures" : "Open failures"} found={failures} />}
            {waiting.total > 0 && (
              <section className="grid gap-3"><h2 className="font-semibold">Waiting for approval</h2>
                <ul className="divide-y rounded-lg border">
                  {waiting.rows.map((w) => (
                    <li key={w.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-4 py-3 text-sm">
                      <Link href={`/proposals/${w.id}`} className="min-w-0 font-medium [overflow-wrap:anywhere] hover:underline">{w.company}</Link><span className="text-muted-foreground min-w-0 [overflow-wrap:anywhere]">{w.who}. Sent <Ago at={w.at} /></span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
          <section className="grid gap-4"><h2 className="font-semibold">{total === 1 ? "1 proposal" : `All ${total.toLocaleString("en")} proposals`} by status</h2>
            <ul className="grid gap-3 text-sm">
              {stages.map((s) => (
                <li key={s.status} className="grid grid-cols-[7.5rem_minmax(0,1fr)_2.75rem] items-center gap-3">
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

function Steps({ title, found: { total, steps }, empty }: { title: string; found: Pick<Found, "total" | "steps">; empty?: string }) {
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
      {total > SHOWN && <Link href="/proposals" className="text-muted-foreground hover:text-foreground justify-self-start text-sm underline underline-offset-4">See all {total}</Link>}
    </section>
  )
}
