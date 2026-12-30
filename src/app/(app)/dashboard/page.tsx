import type { Metadata } from "next"
import Link from "next/link"
import { after } from "next/server"
import { BadgeCheckIcon, CircleCheckIcon, FileSignatureIcon, MessageSquareWarningIcon, OctagonXIcon, PlusIcon } from "lucide-react"
import { CARD, Card, GRID, STEP } from "@/components/dashboard/card"
import { DayChart } from "@/components/dashboard/day-chart"
import { Work } from "@/components/dashboard/work"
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
import type { Status } from "@/lib/types"
import { cn } from "@/lib/utils"

export const metadata: Metadata = { title: "Dashboard" }

const ICON = {
  decide: { Icon: null, tone: "", label: "", late: true }, waiting: { Icon: null, tone: "", label: "", late: true }, send: { Icon: BadgeCheckIcon, tone: "text-success", label: "Approved", late: false },
  change: { Icon: MessageSquareWarningIcon, tone: "text-warning", label: "Changes requested", late: false }, fix: { Icon: OctagonXIcon, tone: "text-destructive", label: "Failed", late: false },
}
const LONG = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })
const TICK = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })

export default async function DashboardPage() {
  const me = await pageUser()
  // People land here, so this is where a bounce gets noticed.
  after(checkRecentEmails)
  after(watchDailyCheck)
  // Someone can do both jobs, so the page is put together from what they may do.
  const writes = can(me, "write_proposals")
  // The database counts, and gives back the first five of each kind.
  const { total, status, steps, sent, failed, reviewed, worth, days, took, latest } = await getDashboard()
  const found = (kind: Kind): { total: number; steps: Step[] } => ({ total: steps[kind]?.total ?? 0, steps: (steps[kind]?.rows ?? []).map((p) => stepOf(kind, p)) })
  const decide = found("decide"), waiting = found("waiting"), failures = found("other"), fix = found("fix"), change = found("change"), send = found("send")
  const mine = { total: fix.total + change.total + send.total, steps: [...fix.steps, ...change.steps, ...send.steps] }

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

        <section className={CARD}>
          <h2 className="sr-only">Your work</h2>
          <Work groups={[
            { title: "Needs you", count: needs.total, link: <More href="/proposals">All proposals</More>, rows: <Steps steps={needs.steps} end={needs.total ? "Nothing else needs you." : "Nothing needs you right now."} /> },
            ...(waiting.total ? [{ title: "With an approver", count: waiting.total, link: <More href={listPath("in_review")}>All in review</More>, rows: <Steps steps={waiting.steps} end="Nothing else is waiting." /> }] : []),
            ...(failures.total ? [{ title: "Failures", count: failures.total, tone: "text-destructive", link: <More href={listPath("failed")}>All failures</More>, rows: <Steps steps={failures.steps} end="Nothing else failed." /> }] : []),
          ]} />
        </section>

        <Card title="Latest" link={{ href: "/activity", text: "All activity" }}>
          <ul className={LIST}>
            {latest.map((e) => (
              <Row key={e.id} href={e.proposal_id ? `/proposals/${e.proposal_id}/activity` : null} title={e.summary} text={[e.company, whoDid(e, me.id)].filter(Boolean).join(", ")} failed={e.level === "error"} time={<Ago at={e.created_at} />} />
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

/** Amber once it is more than a day. */
const isLate = (at: string) => Date.now() - Date.parse(at) > 86_400_000
const Waits = ({ at }: { at: string }) => <span className={isLate(at) ? "text-warning" : undefined}><Ago at={at} bare /></span>
const whoDid = (e: Dashboard["latest"][number], me: string) => (e.actor_id === me ? "you" : e.actor_id ? e.actor ?? "someone" : e.type.startsWith("email.") ? "email service" : "the app")

/** Both lists have room for five rows of the same height, so their lines run on from one card to the other. */
const LIST = "flex flex-1 flex-col text-sm xl:min-h-[20.25rem]"
const More = ({ href, children }: { href: string; children: string }) => <Link href={href} className="hover:text-foreground underline underline-offset-4">{children}</Link>

/** Two lines, and the whole row is the link. */
function Row({ href, title, text, icon, failed, price, time }: { href: string | null; title: string; text: string; icon?: React.ReactNode; failed?: boolean; price?: string; time: React.ReactNode }) {
  return (
    <li className={cn("relative flex h-[4.0625rem] gap-4 border-b px-4 py-3 nth-5:h-16 nth-5:border-b-0", href && "hover:bg-muted/40")}>
      <div className="min-w-0 flex-1">
        <p className={cn("truncate", failed && "text-destructive")} title={title}>{failed && <OctagonXIcon className="mr-1.5 inline size-4 align-[-3px]" aria-label="Failure" />}
          {href ? <Link href={href} className="font-medium after:absolute after:inset-0 focus-visible:outline-2">{title}</Link> : title}</p>
        <p className="text-muted-foreground truncate" title={text}>{icon}{text}</p>
      </div>
      <div className="shrink-0 text-right whitespace-nowrap">{price !== undefined && <p className={cn("tabular-nums", !price && "text-muted-foreground")}>{price || "No price"}</p>}<p className="text-muted-foreground">{time}</p></div>
    </li>
  )
}

/** A short list says that it is complete, so the space below it does not look like something is missing. */
const Steps = ({ steps, end }: { steps: Step[]; end: string }) => (
  <div className={LIST}>
    <ul>{steps.slice(0, 5).map((s) => {
      const { Icon, tone, label, late } = ICON[s.kind]
      return <Row key={s.id} href={s.href} title={s.company} text={s.text} price={s.price} time={late ? <Waits at={s.at} /> : <Ago at={s.at} />}
        icon={Icon && <Icon className={cn("mr-1.5 inline size-4 align-[-3px]", tone)} aria-label={label} />} />
    })}</ul>
    {steps.length < 5 && <p className="text-muted-foreground flex flex-1 items-center justify-center gap-2 px-4 py-5"><CircleCheckIcon className="text-success size-4" />{end}</p>}
  </div>
)
