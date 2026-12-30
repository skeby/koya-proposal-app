import Link from "next/link"
import { CircleAlertIcon } from "lucide-react"
import { When } from "@/components/time"
import type { Event } from "@/lib/types"

const text = (v: unknown) => (typeof v === "string" && v ? v : null)

const STEP: Record<string, string> = { ai: "AI", pdf: "PDF", email: "email", approval: "approval", logging: "saving the record", saving: "saving", checks: "checks before sending", alert: "alert", "input check": "input check" }

/**
 * The log. Everyone sees which step failed and a reference to quote. The technical reason is only for those who run
 * the app (`technical`), because it means nothing to anyone else.
 */
export function EventList({ events, names, companies, technical = false, empty = "Nothing has happened yet." }: { events: Event[]; names: Record<string, string>; companies?: Record<string, string>; technical?: boolean; empty?: string }) {
  if (!events.length) return <p className="text-muted-foreground rounded-lg border border-dashed p-8 text-center text-sm">{empty}</p>
  return (
    <ol className="divide-y rounded-lg border text-sm">
      {events.map((e) => {
        const error = e.level === "error"
        const step = text(e.detail.step)
        const raw = text(e.detail.raw)
        const comment = text(e.detail.comment) ?? text(e.detail.instruction)
        const fields = Array.isArray(e.detail.fields) ? e.detail.fields.map((f) => String(f).replace(/_/g, " ")).join(", ") : null
        return (
          <li key={e.id} className="grid gap-1 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-4">
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <p className={error ? "text-destructive flex gap-2 font-medium" : ""}>{error && <CircleAlertIcon className="mt-0.5 size-4 shrink-0" aria-label="Failure" />}{e.summary}</p>
              {companies && e.proposal_id && <Link className="text-muted-foreground hover:text-foreground underline underline-offset-4" href={`/proposals/${e.proposal_id}/activity`}>{companies[e.proposal_id] ?? "Proposal"}</Link>}
              {companies && !e.proposal_id && text(e.detail.company) && <p className="text-muted-foreground">{text(e.detail.company)} (deleted)</p>}
              {comment && <p className="text-muted-foreground whitespace-pre-line">“{comment}”</p>}
              {fields && <p className="text-muted-foreground">{fields}</p>}
              {error && <p className="text-muted-foreground mt-1 text-xs">{step && `Step: ${STEP[step] ?? step}. `}Reference: {e.id}</p>}
              {error && technical && raw && <p className="text-muted-foreground mt-1 font-mono text-xs">{raw}</p>}
            </div>
            <p className="text-muted-foreground text-xs sm:text-right">{e.actor_id ? names[e.actor_id] ?? "Someone" : e.type.startsWith("email.") ? "Email service" : "The app"}<br /><When at={e.created_at} /></p>
          </li>
        )
      })}
    </ol>
  )
}
