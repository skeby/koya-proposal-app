import { CircleCheckIcon, TriangleAlertIcon } from "lucide-react"
import Link from "next/link"
import { Ago } from "@/components/time"
import { FIELD_LABEL, isBlank, type FieldKey } from "@/lib/proposal/fields"
import { currentCheck } from "@/lib/proposal/review"
import { STATUS } from "@/lib/proposal/status"
import type { Material, Proposal, Status } from "@/lib/types"

/** The parts of the form that Claude writes from. Names, dates, timeline and price are copied by code, so they need no comparing. */
const BASIS: FieldKey[] = ["client_needs_summary", "project_scope", "goals_and_objectives", "recommended_services"]

/** On a phone the parts marked `early` come before the proposal and the rest after it. */
function Part({ title, early, children }: { title: string; early?: boolean; children: React.ReactNode }) {
  return <section className={`grid gap-2 border-t pt-5 first:border-t-0 first:pt-0 ${early ? "max-lg:order-first" : ""}`}><h2 className="text-base font-semibold">{title}</h2>{children}</section>
}

function Note({ ok, children }: { ok?: boolean; children: React.ReactNode }) {
  const Icon = ok ? CircleCheckIcon : TriangleAlertIcon
  return <div className="flex items-start gap-2"><Icon aria-label={ok ? "Fine" : "To look at"} role="img" className={`mt-0.5 size-4 shrink-0 ${ok ? "text-success" : "text-warning"}`} /><div className="grid min-w-0 gap-1.5 [overflow-wrap:anywhere]">{children}</div></div>
}

/** What the approver needs beside the proposal to decide. Everything else is in the Inputs and Email tabs. */
export function ReviewPanel({ proposal, materials, points, saved, others, same, asked }: {
  proposal: Proposal; materials: Material[]; points: string[]
  /** Whether this is a saved client, and which other addresses their company is saved with. */
  saved: boolean; others: string[]
  /** Other proposals for the same client. */
  same: { id: string; company: string; status: Status; owner: string }[]
  /** The changes asked for the last time it was sent back. */
  asked: { name: string; comment: string; at: string } | null
}) {
  const check = currentCheck(proposal)
  return (
    <aside aria-label="For your decision" tabIndex={0} className="min-w-0 gap-5 text-sm max-lg:contents lg:sticky lg:grid lg:top-28 lg:max-h-[calc(100svh-8.75rem)] lg:overflow-y-auto lg:pr-2">
      <Part title="Before you approve" early>
        {!check && <Note><p>The input check has not run on these inputs. Compare the proposal with the material yourself.</p></Note>}
        {points.length > 0
          ? <Note><p>The salesperson ticked these as checked. Look at them again yourself.</p><ul className="list-disc space-y-1 pl-4">{points.map((p, i) => <li key={i}>{p}</li>)}</ul></Note>
          : check && <Note ok><p>No points to check. Every figure in the text comes from the form or the notes.</p></Note>}
        {saved
          ? <Note ok><p>{proposal.client_email} belongs to a saved client.</p></Note>
          : <Note><p>{others.length ? `${proposal.client_email} is new. ${proposal.company_name} is saved with ${others.join(", ")}.` : `${proposal.company_name} is a new client.`} Check that {others.length ? "this address" : proposal.client_email} is right. You confirm it when you approve.</p></Note>}
        {same.length > 0 && (
          <Note><p>There {same.length > 1 ? `are ${same.length} other proposals` : "is another proposal"} for this client. Check that the two do not contradict each other.</p>
            <ul className="list-disc space-y-1 pl-4">{same.slice(0, 5).map((p) => <li key={p.id}><Link href={`/proposals/${p.id}`} className="underline underline-offset-4">{p.company}</Link>, {STATUS[p.status].label.toLowerCase()}, by {p.owner}</li>)}</ul></Note>
        )}
      </Part>
      {asked && (
        <Part title="Changes asked for last time" early>
          <p className="whitespace-pre-line [overflow-wrap:anywhere]">{asked.comment}</p>
          <p className="text-muted-foreground text-xs">{asked.name}, <Ago at={asked.at} /></p>
        </Part>
      )}
      {check && check.questions.length > 0 && (
        <Part title="Still open with the client">
          <ul className="text-muted-foreground list-disc space-y-1 pl-4">{check.questions.map((q, i) => <li key={i}>{q.question}</li>)}</ul>
        </Part>
      )}
      <Part title="What it was written from">
        {materials.length > 0 ? materials.map((m, i) => (
          <details key={m.id} open={i === 0} className="min-w-0 rounded-lg border">
            <summary className="cursor-pointer px-3 py-2 font-medium [overflow-wrap:anywhere]">{m.name}</summary>
            <pre className="border-t px-3 py-2 font-sans leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">{m.content}</pre>
          </details>
        )) : (
          <>
            <p className="text-muted-foreground">No notes or files were added, so this is what the salesperson typed.</p>
            <dl className="grid gap-3">
              {BASIS.filter((f) => !isBlank(proposal.intake[f])).map((f) => (
                <div key={f}><dt className="text-muted-foreground text-xs">{FIELD_LABEL[f]}</dt><dd className="mt-0.5 [overflow-wrap:anywhere] whitespace-pre-line">{proposal.intake[f]}</dd></div>
              ))}
            </dl>
          </>
        )}
      </Part>
    </aside>
  )
}
