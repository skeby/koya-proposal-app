import type { Metadata } from "next"
import Link from "next/link"
import { after } from "next/server"
import { BadgeCheckIcon, ClockIcon, FileSignatureIcon, MessageSquareWarningIcon, OctagonXIcon, PlusIcon } from "lucide-react"
import { DayChart } from "@/components/dashboard/day-chart"
import { SiteHeader } from "@/components/layout/site-header"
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

const ICON = {
  decide: { Icon: ClockIcon, tone: "text-warning", label: "Waiting" }, send: { Icon: BadgeCheckIcon, tone: "text-success", label: "Approved" },
  change: { Icon: MessageSquareWarningIcon, tone: "text-warning", label: "Changes requested" }, fix: { Icon: OctagonXIcon, tone: "text-destructive", label: "Failed" },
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
  const step = (label: string, show: Show, keys: Status[], note: Stage["note"], n = keys.reduce((sum, key) => sum + (status[key] ?? 0), 0), sums: Sum[] = worth.filter((w) => keys.includes(w.status))): Stage =>
    ({ label, href: listPath(show), n, note, ...worthOf(sums, main) })
  // Approved, and something still keeps it from the client.
  const stuck = failed.email ? `${failed.email} did not arrive` : failed.pdf ? `${failed.pdf} ${failed.pdf === 1 ? "has" : "have"} no PDF yet` : failed.sending ? `${failed.sending} stopped halfway` : null
  const pipeline: Stage[] = [
    step("Draft", "draft", ["draft"], null),
    step("In review", "in_review", ["in_review"], reviewed ? { text: <>The oldest waits <Ago at={reviewed} bare /></>, tone: isLate(reviewed) ? "text-warning" : "" } : null),
    step("Approved", stuck && !status.approved ? "failed" : "ready", ["approved", "sending", "delivery_failed"], stuck ? { text: stuck, tone: "text-destructive" } : { text: "Ready to send", tone: "" }),
    step("Sent, last 30 days", "sent", [], { text: sent.delivered === sent.sent ? "All confirmed as delivered" : `${sent.delivered.toLocaleString("en")} confirmed as delivered`, tone: "" }, sent.sent, days),
  ]
  const needs = { total: decide.total + mine.total, steps: [...decide.steps, ...mine.steps] }

  return (
    <>
      {header}
      <div className="grid flex-1 content-start gap-8 p-4 lg:p-6">
        <section aria-label="Proposals by step" className="bg-border grid grid-cols-2 gap-px overflow-hidden rounded-lg border xl:grid-cols-4">{pipeline.map((s) => <StageCell key={s.label} stage={s} />)}</section>
        <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_24rem]">
          {/* The chart takes the height that is left, so both columns end at the same place. */}
          <div className="flex min-w-0 flex-col gap-8">
            <Block title="Needs you" count={needs.total}><Steps found={needs} empty="Nothing needs you right now." /></Block>
            {failures.total > 0 && <Block title={writes ? "Other people's failures" : "Open failures"} count={failures.total}><Steps found={failures} /></Block>}
            {waiting.total > 0 && (
              <Block title="With an approver" count={waiting.total}>
                <ul className="divide-y rounded-lg border">
                  {waiting.rows.map((w) => (
                    <li key={w.id} className="relative flex items-center gap-4 px-4 py-3 text-sm">
                      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]"><Link href={`/proposals/${w.id}`} className="font-medium after:absolute after:inset-0 hover:underline focus-visible:outline-2">{w.company}</Link><p className="text-muted-foreground">{w.who}</p></div>
                      <Terms price={w.price}><Waits at={w.at} /></Terms>
                    </li>
                  ))}
                </ul>
              </Block>
            )}
            <Block title="Sent each day" note="Last 30 days" grows>
              {sent.sent === 0 ? <p className="text-muted-foreground rounded-lg border border-dashed p-4 text-sm">Nothing was sent in the last 30 days.</p>
                : <div className="flex flex-1 flex-col rounded-lg border p-4"><DayChart bars={everyDay(days).map((d) => ({ n: d.n, date: LONG.format(new Date(d.day)), tick: TICK.format(new Date(d.day)), worth: inFull(d.sums, main) }))} /></div>}
            </Block>
          </div>
          <div className="grid min-w-0 content-start gap-8">
            <Block title="Latest" link={{ href: "/activity", text: "All activity" }}>
              <ul className="divide-y rounded-lg border">
                {latest.map((e) => (
                  <li key={e.id} className="relative flex gap-4 px-4 py-3 text-sm">
                    <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                      <p className={cn("line-clamp-2", e.level === "error" && "text-destructive")}>{e.level === "error" && <OctagonXIcon className="mr-1.5 inline size-4 align-[-3px]" aria-label="Failure" />}
                        {e.proposal_id ? <Link href={`/proposals/${e.proposal_id}/activity`} className="after:absolute after:inset-0 hover:underline focus-visible:outline-2">{e.summary}</Link> : e.summary}</p>
                      <p className="text-muted-foreground truncate">{[e.company, whoDid(e, me.id)].filter(Boolean).join(", ")}</p>
                    </div>
                    <span className="text-muted-foreground text-xs leading-5 whitespace-nowrap"><Ago at={e.created_at} /></span>
                  </li>
                ))}
              </ul>
            </Block>
            {took.n > 0 && took.total !== null && (
              <Block title="Where the time goes" note="Last 30 days">
                <div className="grid gap-5 rounded-lg border p-4 text-sm">
                  <p><span className="text-3xl font-semibold tracking-tight">{lasted(took.total)}</span><span className="text-muted-foreground block">from saving the form to sending the proposal</span></p>
                  <dl className="grid gap-4">
                    {([["Writing and checking", took.write], ["Waiting for approval", took.approve], ["Sending after approval", took.send]] as const).map(([label, seconds]) => (
                      <div key={label} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1.5"><dt>{label}</dt><dd className="tabular-nums">{lasted(seconds ?? 0)}</dd>
                        <dd aria-hidden className="bg-muted col-span-2 h-2 overflow-hidden rounded-full"><span className="bg-foreground/85 block h-full rounded-r-full" style={{ width: `${((seconds ?? 0) / Math.max(took.write ?? 0, took.approve ?? 0, took.send ?? 0, 1)) * 100}%` }} /></dd></div>
                    ))}
                  </dl>
                  <p className="text-muted-foreground text-xs">{took.n === 1 ? "From the one proposal that was sent." : `The middle of ${took.n.toLocaleString("en")} proposals: half were faster, half slower.`}</p>
                </div>
              </Block>
            )}
          </div>
        </div>
      </div>
    </>
  )
}

/** One step of the pipeline: how many proposals are in it and what they are worth. It leads to those proposals. */
type Stage = { label: string; href: string; n: number; big: { in: string; sum: number } | null; others: string; unpriced: number; note: { text: React.ReactNode; tone: string } | null }
function StageCell({ stage: { label, href, n, big, others, unpriced, note } }: { stage: Stage }) {
  return (
    <Link href={href} className="bg-background hover:bg-muted/40 flex min-w-0 flex-col gap-1 p-4 focus-visible:outline-2 focus-visible:-outline-offset-2 xl:p-5">
      <span className="text-muted-foreground flex justify-between gap-3 text-sm"><span>{label}</span><span className="tabular-nums">{n.toLocaleString("en")}</span></span>
      {big ? <span className="text-2xl font-semibold tracking-tight sm:text-3xl" title={full(big.in, big.sum)}>{short(big.in, big.sum)}</span> : <span className="text-muted-foreground text-2xl font-semibold tracking-tight sm:text-3xl">{n ? "No price" : "None"}</span>}
      {others && <span className="text-sm">{others}</span>}
      {n > 0 && (unpriced > 0 && unpriced < n ? <span className="text-muted-foreground text-sm">{unpriced} {unpriced === 1 ? "has" : "have"} no price yet</span> : note && <span className={cn("text-muted-foreground text-sm", note.tone)}>{note.text}</span>)}
    </Link>
  )
}

function Block({ title, count, note, link, grows = false, children }: { title: string; count?: number; note?: string; grows?: boolean; link?: { href: string; text: string }; children: React.ReactNode }) {
  return (
    <section className={cn("flex min-w-0 flex-col gap-3", grows && "flex-1")}>
      <div className="flex items-baseline justify-between gap-4"><h2 className="font-semibold">{title}{count ? <span className="text-muted-foreground font-normal tabular-nums"> {count.toLocaleString("en")}</span> : null}</h2>
        {note && <span className="text-muted-foreground text-sm">{note}</span>}{link && <Link href={link.href} className="text-muted-foreground hover:text-foreground text-sm underline underline-offset-4">{link.text}</Link>}</div>
      {children}
    </section>
  )
}

/** The price of a row, and under it how long it has waited. */
const Terms = ({ price, children }: { price: string; children: React.ReactNode }) => <div className="text-right text-sm"><p className={cn("tabular-nums", !price && "text-muted-foreground")}>{price || "No price"}</p><p>{children}</p></div>
/** Amber once it is more than a day. */
const isLate = (at: string) => Date.now() - Date.parse(at) > 86_400_000
const Waits = ({ at }: { at: string }) => <span className={isLate(at) ? "text-warning" : "text-muted-foreground"}><Ago at={at} bare /></span>
const whoDid = (e: Dashboard["latest"][number], me: string) => (e.actor_id === me ? "you" : e.actor_id ? e.actor ?? "someone" : e.type.startsWith("email.") ? "email service" : "the app")

function Steps({ found: { total, steps }, empty }: { found: Pick<Found, "total" | "steps">; empty?: string }) {
  if (!steps.length) return <p className="text-muted-foreground rounded-lg border border-dashed p-4 text-sm">{empty}</p>
  return (
    <>
      <ul className="divide-y rounded-lg border">
        {steps.slice(0, SHOWN).map((s) => {
          const { Icon, tone, label } = ICON[s.kind]
          return (
            <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3">
              <Icon className={cn("size-4.5 shrink-0", tone)} aria-label={label} />
              <div className="min-w-0 flex-1 basis-40 text-sm [overflow-wrap:anywhere]"><p className="font-medium">{s.company}</p><p className="text-muted-foreground line-clamp-3">{s.text}</p></div>
              <Terms price={s.price}>{s.kind === "decide" ? <Waits at={s.at} /> : <span className="text-muted-foreground"><Ago at={s.at} /></span>}</Terms>
              <Button asChild size="sm" variant="outline" className="max-sm:w-full"><Link href={s.href}>{s.action}<span className="sr-only">: {s.company}</span></Link></Button>
            </li>
          )
        })}
      </ul>
      {total > SHOWN && <Link href="/proposals" className="text-muted-foreground hover:text-foreground justify-self-start text-sm underline underline-offset-4">See all {total.toLocaleString("en")}</Link>}
    </>
  )
}
