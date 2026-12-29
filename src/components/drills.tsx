"use client"

import { FlaskConicalIcon } from "lucide-react"
import { setDrill } from "@/app/actions"
import { useAction } from "@/components/use-action"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"

const DRILLS = [
  { step: "claude", title: "Claude cannot be reached", note: "The next draft or rewrite fails." },
  { step: "approval", title: "The decision cannot be saved", note: "The next approval or request for changes fails." },
  { step: "pdf", title: "The PDF cannot be created", note: "The next approval or PDF retry fails." },
  { step: "email", title: "Resend refuses the email", note: "The next send fails before anything goes out." },
  { step: "logging", title: "Saving the record fails", note: "The next email goes out, but the app cannot log it." },
]

/** Makes a step fail on purpose, to show what people see and how they recover. */
export function Drills({ on }: { on: string[] }) {
  const { busy, run } = useAction()
  return (
    <Dialog>
      <DialogTrigger asChild><Button size="sm" variant="outline" className={on.length ? "border-warning dark:border-warning" : undefined}><FlaskConicalIcon />Failure drill{on.length > 0 && `: ${on.length} on`}</Button></DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Failure drill</DialogTitle>
          <DialogDescription>Make one step fail once, to see what people see and how they recover. It affects whoever does that step next, then switches itself off.</DialogDescription></DialogHeader>
        <ul className="divide-y rounded-lg border">
          {DRILLS.map((d) => (
            <li key={d.step} className="flex items-start gap-3 px-4 py-3">
              <Checkbox id={d.step} className="mt-0.5" checked={on.includes(d.step)} disabled={busy} onCheckedChange={(v) => run(() => setDrill(d.step, v === true))} />
              <Label htmlFor={d.step} className="grid gap-1 leading-snug"><span>{d.title}</span><span className="text-muted-foreground font-normal">{d.note}</span></Label>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
