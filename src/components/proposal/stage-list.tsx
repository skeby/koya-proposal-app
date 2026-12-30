import { BadgeCheckIcon, CircleDashedIcon, ClockIcon } from "lucide-react"
import { Ago } from "@/components/time"

export type ShownStage = { name: string; state: "done" | "now" | "next"; who: string; at?: string }

/** Where a proposal is in its approval. Only drawn when there is more than one stage. */
export function StageList({ stages }: { stages: ShownStage[] }) {
  return (
    <ol aria-label="Approval stages" className="grid gap-2 text-sm">
      {stages.map((s, i) => {
        const Icon = s.state === "done" ? BadgeCheckIcon : s.state === "now" ? ClockIcon : CircleDashedIcon
        return (
          <li key={i} className="flex items-start gap-2" aria-current={s.state === "now" ? "step" : undefined}>
            <Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${s.state === "done" ? "text-success" : s.state === "now" ? "text-warning" : "text-muted-foreground"}`} />
            <span className="min-w-0 [overflow-wrap:anywhere]"><span className={s.state === "next" ? "text-muted-foreground" : "font-medium"}>{i + 1}. {s.name}</span>
              <span className="text-muted-foreground block">{s.state === "done" ? <>Approved by {s.who}{s.at && <>, <Ago at={s.at} /></>}</> : s.state === "now" ? (s.who ? `Waiting for ${s.who}` : "Nobody can decide this at the moment") : "Not started"}</span></span>
          </li>
        )
      })}
    </ol>
  )
}
