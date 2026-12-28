"use client"

import { Trash2Icon } from "lucide-react"
import { useState } from "react"
import { addRecipient, removeRecipient, setDrill } from "@/app/actions"
import { Confirm } from "@/components/confirm"
import { Ago } from "@/components/time"
import { useAction } from "@/components/use-action"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"

export function Recipients({ items }: { items: { email: string; by: string; at: string }[] }) {
  const { busy, error, run, clear } = useAction()
  const [email, setEmail] = useState("")
  return (
    <section aria-labelledby="recipients" className="grid gap-4">
      <div><h2 id="recipients" className="font-semibold">Allowed recipients</h2>
        <p className="text-muted-foreground text-sm">Proposals can only be emailed to these addresses. The list is checked again each time someone presses Send.</p></div>
      <form className="flex flex-col gap-2 sm:flex-row sm:items-start" onSubmit={(e) => { e.preventDefault(); run(() => addRecipient(email), { success: `Added ${email.trim().toLowerCase()}`, quiet: true, then: () => setEmail("") }) }}>
        <div className="grid flex-1 gap-1.5">
          <Label htmlFor="recipient" className="sr-only">Email address</Label>
          <Input id="recipient" type="email" autoComplete="off" placeholder="ada@example.com" value={email} aria-invalid={Boolean(error) || undefined} aria-describedby="recipient-error" onChange={(e) => { setEmail(e.target.value); clear() }} />
          <p id="recipient-error" role="alert" className="text-destructive text-xs empty:hidden">{error}</p>
        </div>
        <Button type="submit" disabled={busy || !email.trim()}>{busy && <Spinner />}Add address</Button>
      </form>
      {items.length === 0 ? <p className="text-muted-foreground rounded-lg border border-dashed p-4 text-sm">The list is empty, so nothing can be sent yet.</p> : (
        <ul className="divide-y rounded-lg border">
          {items.map((r) => (
            <li key={r.email} className="flex items-center gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium" title={r.email}>{r.email}</p><p className="text-muted-foreground text-xs">Added by {r.by}, <Ago at={r.at} /></p></div>
              <Confirm busy={busy} title="Remove this address?" action="Remove" description={`Proposals can no longer be sent to ${r.email}, including ones already approved.`}
                trigger={<Button variant="ghost" size="icon" className="size-8" aria-label={`Remove ${r.email}`}><Trash2Icon /></Button>}
                onConfirm={(close) => run(() => removeRecipient(r.email), { success: `Removed ${r.email}`, then: close })} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

const DRILLS = [
  { step: "claude", title: "Claude cannot be reached", note: "The next draft or rewrite fails." },
  { step: "pdf", title: "The PDF cannot be created", note: "The next approval or PDF retry fails." },
  { step: "email", title: "Resend refuses the email", note: "The next send fails before anything goes out." },
  { step: "logging", title: "Saving the record fails", note: "The next email goes out, but the app cannot log it." },
]

export function Drills({ on }: { on: string[] }) {
  const { busy, run } = useAction()
  return (
    <section aria-labelledby="drills" className="grid gap-4">
      <div><h2 id="drills" className="font-semibold">Failure drill</h2>
        <p className="text-muted-foreground text-sm">Make one step fail once, to see what people see and how they recover. It switches itself off after that one failure.</p></div>
      <ul className="divide-y rounded-lg border">
        {DRILLS.map((d) => (
          <li key={d.step} className="flex items-start gap-3 px-4 py-3">
            <Checkbox id={d.step} className="mt-0.5" checked={on.includes(d.step)} disabled={busy} onCheckedChange={(v) => run(() => setDrill(d.step, v === true))} />
            <Label htmlFor={d.step} className="grid gap-1 leading-snug"><span>{d.title}</span><span className="text-muted-foreground font-normal">{d.note}</span></Label>
          </li>
        ))}
      </ul>
    </section>
  )
}
