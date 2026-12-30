import type { Metadata } from "next"
import Link from "next/link"
import { after } from "next/server"
import { BadgeCheckIcon, CircleCheckIcon, ClockIcon, FileSignatureIcon, MessageSquareWarningIcon, OctagonXIcon, PlusIcon, type LucideIcon } from "lucide-react"
import { Card, GRID, STEP } from "@/components/dashboard/card"
import { DayChart } from "@/components/dashboard/day-chart"
import { SiteHeader } from "@/components/layout/site-header"
import { STATUS_ICON } from "@/components/status-badge"
import { Ago } from "@/components/time"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { pageUser } from "@/lib/auth"
import { everyDay, lasted, stepOf, type Dashboard, type Kind, type Step } from "@/lib/dashboard"
import { getDashboard } from "@/lib/data"
import { watchDailyCheck } from "@/lib/daily"
import { checkRecentEmails } from "@/lib/email/reports"
import { full, inFull, mainCurrency, short, worthOf, type Sum } from "@/lib/money"
import { can } from "@/lib/permissions"
import { listPath, type Show } from "@/lib/proposal/filters"
import { amountLine } from "@/lib/proposal/price"
import { anyOf, stageOf } from "@/lib/proposal/status"
import type { Status } from "@/lib/types"
import { cn } from "@/lib/utils"

export const metadata: Metadata = { title: "Dashboard" }

/** The button says it in one word, and the line beside it says why. */
const ICON = {
  decide: { Icon: ClockIcon, tone: "text-warning", label: "Waiting", action: "Review" }, send: { Icon: BadgeCheckIcon, tone: "text-success", label: "Approved", action: "Send" },
  change: { Icon: MessageSquareWarningIcon, tone: "text-warning", label: "Changes requested", action: "Edit" }, fix: { Icon: OctagonXIcon, tone: "text-destructive", label: "Failed", action: "Fix" },
}
const SHOWN = 8
const LONG = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })
const TICK = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })
type Found = { total: number; oldest: string | null; steps: Step[] }

export default async function DashboardPage() {
  const me = await pageUser()
  // People land here, so this is where a bounce gets noticed.
  after(checkRecentEmails)
  after(watchDailyCheck)
  // Someone can do both jobs, so the page is put together from what they may do.
  const writes = can(me, "write_proposals")
  // The database counts, and gives back the first eight of each kind.
  const { total, status, steps, sent, failed, reviewed, worth, days, took, latest } = await getDashboard()
  const found = (kind: Exclude<Kind, "waiting">): Found => ({ total: steps[kind]?.total ?? 0, oldest: steps[kind]?.oldest ?? null, steps: (steps[kind]?.rows ?? []).map((p) => stepOf(kind, p)) })
  const decide = found("decide"), failures = found("other"), fix = found("fix"), change = found("change"), send = found("send")
  const mine = { total: fix.total + change.total + send.total, steps: [...fix.steps, ...change.steps, ...send.steps] }
  const waiting = { total: steps.waiting?.total ?? 0, oldest: steps.waiting?.oldest ?? null, rows: (steps.waiting?.rows ?? []).map((p) => ({
    id: p.id, company: p.company_name, at: p.submitted_at ?? p.updated_at, price: amountLine(p.price ?? ""), who: `${p.asked.length ? `With ${anyOf(p.asked)}` : "Nobody can decide it now"}${stageOf(p, ", stage ")}`,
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

  // Everything is added up for each currency on its own. The large number is the one that most proposals use.
  const main = mainCurrency([...worth, ...days])
  const step = (label: string, status_: Status, show: Show, keys: Status[], note: (unpriced: number) => Stage["note"], n = keys.reduce((sum, key) => sum + (status[key] ?? 0), 0), sums: Sum[] = worth.filter((w) => keys.includes(w.status))): Stage => {
    const { unpriced, ...amounts } = worthOf(sums, main)
    return { label, status: status_, href: listPath(show), n, main, ...amounts, note: n ? note(unpriced) : null }
  }
  // Approved, and something still keeps it from the client.
  const stuck = failed.email ? `${failed.email} did not arrive` : failed.pdf ? `${failed.pdf} without a PDF` : failed.sending ? `${failed.sending} stopped halfway` : null
  const pipeline: Stage[] = [
    step("Draft", "draft", "draft", ["draft"], (unpriced) => (unpriced ? { text: `${unpriced} without a price` } : null)),
    step("In review", "in_review", "in_review", ["in_review"], () => reviewed ? { text: <>oldest <Ago at={reviewed} bare /></>, tone: isLate(reviewed) ? "text-warning" : undefined } : null),
    step("Approved", "approved", stuck && !status.approved ? "failed" : "ready", ["approved", "sending", "delivery_failed"], () => (stuck ? { text: stuck, tone: "text-destructive" } : { text: "ready to send" })),
    step("Sent, last 30 days", "sent", "sent", [], () => ({ text: sent.delivered === sent.sent ? "all delivered" : `${sent.delivered.toLocaleString("en")} delivered` }), sent.sent, days),
  ]
  const needs = { total: decide.total + mine.total, steps: [...decide.steps, ...mine.steps] }

  return (
    <>
      {header}
      <div className={cn(GRID, "flex-1 content-start p-4 lg:p-6")}>
        <h2 className="sr-only">Proposals by step</h2>
        {pipeline.map((s) => <StageCard key={s.label} stage={s} />)}

        <Card title="Needs you" count={needs.total}>
          {needs.total ? <Steps found={needs} /> : <p className={cn("text-muted-foreground flex items-center justify-center gap-2 px-4 py-6 text-sm", !failures.total && !waiting.total && "flex-1")}><CircleCheckIcon className="text-success size-4" />Nothing needs you right now.</p>}
          {failures.total > 0 && <><Group title={writes ? "Failures of others" : "Failures"} count={failures.total} /><Steps found={failures} /></>}
          {waiting.total > 0 && (
            <>
              <Group title="With an approver" count={waiting.total} />
              <ul className="divide-y">
                {waiting.rows.map((w) => <Row key={w.id} Icon={ClockIcon} tone="text-muted-foreground" label="In review" company={w.company} text={w.who} price={w.price} time={<Waits at={w.at} />} href={`/proposals/${w.id}`} action="Open" />)}
              </ul>
            </>
          )}
        </Card>

        <Card title="Latest" link={{ href: "/activity", text: "All activity" }}>
          {/* As many entries as fit beside the other card, at least five, and never half a one: what does not fit goes to a second column, which is cut off. */}
          <ul className="flex min-h-[20.25rem] flex-1 basis-0 flex-col flex-wrap overflow-hidden">
            {latest.map((e, i) => (
              <li key={e.id} className={cn("relative flex w-full gap-4 px-4 py-3 text-sm", i ? "h-[4.0625rem] border-t" : "h-16")}>
                <div className="min-w-0 flex-1">
                  <p className={cn("truncate", e.level === "error" && "text-destructive")} title={e.summary}>{e.level === "error" && <OctagonXIcon className="mr-1.5 inline size-4 align-[-3px]" aria-label="Failure" />}
                    {e.proposal_id ? <Link href={`/proposals/${e.proposal_id}/activity`} className="after:absolute after:inset-0 hover:underline focus-visible:outline-2">{e.summary}</Link> : e.summary}</p>
                  <p className="text-muted-foreground truncate">{[e.company, whoDid(e, me.id)].filter(Boolean).join(", ")}</p>
                </div>
                <span className="text-muted-foreground whitespace-nowrap"><Ago at={e.created_at} /></span>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Sent each day" note="Last 30 days">
          {sent.sent === 0 ? <p className="text-muted-foreground grid min-h-64 flex-1 place-items-center p-4 text-sm">Nothing was sent in the last 30 days.</p>
            : <DayChart bars={everyDay(days).map((d) => ({ n: d.n, date: LONG.format(new Date(d.day)), tick: TICK.format(new Date(d.day)), worth: inFull(d.sums, main) }))} />}
        </Card>

        <Card title="Where the time goes" note="Last 30 days">
          {took.total === null ? <p className="text-muted-foreground grid min-h-64 flex-1 place-items-center p-4 text-center text-sm">Shown once a proposal has been sent.</p> : (
            <div className="flex flex-1 flex-col justify-between gap-5 p-4 text-sm">
              <div><p className="text-3xl font-semibold tracking-tight">{lasted(took.total)}</p><p className="text-muted-foreground mt-1.5">from saving the form to sending the proposal</p></div>
              <dl className="grid gap-4">
                {([["Writing and checking", took.write], ["Waiting for approval", took.approve], ["Sending after approval", took.send]] as const).map(([label, seconds]) => (
                  <div key={label} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2"><dt>{label}</dt><dd className="tabular-nums">{lasted(seconds ?? 0)}</dd>
                    <dd aria-hidden className="bg-muted col-span-2 h-2 overflow-hidden rounded-full"><span className="bg-foreground/85 block h-full rounded-r-full" style={{ width: `${((seconds ?? 0) / Math.max(took.write ?? 0, took.approve ?? 0, took.send ?? 0, 1)) * 100}%` }} /></dd></div>
                ))}
              </dl>
              <p className="text-muted-foreground">{took.n === 1 ? "From the one proposal that was sent." : `The middle of ${took.n.toLocaleString("en")} proposals: half were faster, half slower.`}</p>
            </div>
          )}
        </Card>
      </div>
    </>
  )
}

type Stage = { label: string; status: Status; href: string; n: number; main: string; big: { in: string; sum: number } | null; others: string; note: { text: React.ReactNode; tone?: string } | null }
/** One step of the pipeline. Three lines in every one of them, so they stand level: the step, what the proposals are worth, and how many there are. */
function StageCard({ stage: { label, status, href, n, main, big, others, note } }: { stage: Stage }) {
  const Icon = STATUS_ICON[status]
  return (
    <Link href={href} className={cn(STEP, "hover:bg-muted/40 text-sm focus-visible:outline-2")}>
      <span className="text-muted-foreground flex items-center justify-between gap-2"><span className="truncate">{label}</span><Icon aria-hidden className="size-4 shrink-0 max-sm:hidden" /></span>
      <span className="flex flex-wrap items-baseline gap-x-2">
        {big ? <span className="text-2xl font-semibold tracking-tight sm:text-3xl" title={full(big.in, big.sum)}>{short(big.in, big.sum)}</span> : <span className="text-muted-foreground text-2xl font-semibold tracking-tight sm:text-3xl">{n ? "No price" : `${main}0`}</span>}
        {others && <span className="text-muted-foreground">{others}</span>}
      </span>
      <span className="text-muted-foreground">{n ? `${n.toLocaleString("en")} ${n === 1 ? "proposal" : "proposals"}` : "No proposals"}{note && <>, <span className={note.tone}>{note.text}</span></>}</span>
    </Link>
  )
}

/** A second list inside a card. Its rows have the same columns as those above it. */
const Group = ({ title, count }: { title: string; count: number }) => <h3 className="bg-muted/40 text-muted-foreground flex items-baseline gap-2 border-y px-4 py-1.5 text-sm">{title}<span>{count.toLocaleString("en")}</span></h3>

/** Amber once it is more than a day. */
const isLate = (at: string) => Date.now() - Date.parse(at) > 86_400_000
const Waits = ({ at }: { at: string }) => <span className={isLate(at) ? "text-warning" : undefined}><Ago at={at} bare /></span>
const whoDid = (e: Dashboard["latest"][number], me: string) => (e.actor_id === me ? "you" : e.actor_id ? e.actor ?? "someone" : e.type.startsWith("email.") ? "email service" : "the app")

/** One proposal: what it is about, the price and the time, and a button. The button is as wide in every row, so the amounts stand under each other. */
function Row({ Icon, tone, label, company, text, price, time, href, action }: { Icon: LucideIcon; tone: string; label: string; company: string; text: string; price: string; time: React.ReactNode; href: string; action: string }) {
  return (
    <li className="grid min-h-16 grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-x-4 px-4 py-3 text-sm sm:grid-cols-[1rem_minmax(0,1fr)_auto_4.5rem]">
      <Icon className={cn("size-4", tone)} aria-label={label} />
      <div className="min-w-0"><p className="truncate font-medium" title={company}>{company}</p><p className="text-muted-foreground line-clamp-2 [overflow-wrap:anywhere]" title={text}>{text}</p></div>
      <div className="text-right"><p className={cn("whitespace-nowrap tabular-nums", !price && "text-muted-foreground")}>{price || "No price"}</p><p className="text-muted-foreground">{time}</p></div>
      <Button asChild size="sm" variant="outline" className="max-sm:col-span-3 max-sm:mt-3 sm:px-0"><Link href={href}>{action}<span className="sr-only">: {company}</span></Link></Button>
    </li>
  )
}

function Steps({ found: { total, steps } }: { found: Pick<Found, "total" | "steps"> }) {
  return (
    <>
      <ul className="divide-y">
        {steps.slice(0, SHOWN).map((s) => {
          const { Icon, tone, label, action } = ICON[s.kind]
          return <Row key={s.id} Icon={Icon} tone={tone} label={label} company={s.company} text={s.text} price={s.price} time={s.kind === "decide" ? <Waits at={s.at} /> : <Ago at={s.at} />} href={s.href} action={s.own ? action : s.kind === "decide" ? action : "Open"} />
        })}
      </ul>
      {total > SHOWN && <Link href="/proposals" className="text-muted-foreground hover:text-foreground border-t px-4 py-3 text-sm underline underline-offset-4">See all {total.toLocaleString("en")}</Link>}
    </>
  )
}
