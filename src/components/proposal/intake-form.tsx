"use client"

import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { createProposal, saveInputs } from "@/app/actions"
import { getKept, inputsKey, keep, newInputsKey } from "@/components/unsaved"
import { useAction } from "@/components/use-action"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { EMPTY_INTAKE, FIELDS, intakeSchema, isBlank, type FieldKey } from "@/lib/proposal/fields"
import type { Intake } from "@/lib/types"
import { cn } from "@/lib/utils"

const GROUPS: { title: string; note: string; fields: FieldKey[] }[] = [
  { title: "Client", note: "Needed to start.", fields: ["client_name", "client_email", "company_name"] },
  { title: "Call", note: "", fields: ["date_of_call", "salesperson_name", "client_needs_summary"] },
  { title: "Project", note: "Leave a field empty if you do not know yet. The draft will mark it as To confirm.", fields: ["project_scope", "goals_and_objectives", "recommended_services"] },
  { title: "Terms", note: "Claude never writes these. They are printed exactly as you type them.", fields: ["proposed_timeline", "estimated_pricing"] },
]
const SHORT = new Set<FieldKey>(["client_name", "client_email", "company_name", "date_of_call", "salesperson_name"])
const REQUIRED = new Set<FieldKey>(["client_name", "client_email", "company_name"])

/** A made-up client, so the app can be tried without typing eleven fields. */
const SAMPLE: Partial<Intake> = {
  client_name: "Amara Nwosu", client_email: "delivered@resend.dev", company_name: "Palmgrove Dental",
  client_needs_summary: "Palmgrove Dental runs three clinics in Lagos. Reception staff confirm every appointment by phone, which takes about 3 hours a day per clinic. Around 18% of patients still do not show up, and nobody can see no-shows across the three clinics.",
  project_scope: "Automated appointment reminders by SMS and WhatsApp for all three clinics, connected to their existing booking calendar. A simple dashboard showing confirmations and no-shows by clinic. Not included: replacing the booking system, or taking payments.",
  goals_and_objectives: "Bring no-shows below 10%. Free reception staff from confirmation calls. Let the practice manager see all three clinics in one place.",
  recommended_services: "Reminder workflow for SMS and WhatsApp\nConnection to the existing booking calendar\nNo-show dashboard\nStaff training session and a written guide",
  proposed_timeline: "6 weeks from signing: 1 week of setup, 3 weeks of build, 2 weeks of testing in one clinic before the other two.",
  estimated_pricing: "₦3,200,000, paid in two halves: 50% at the start and 50% at handover.",
}

export function IntakeForm({ proposal, me, salesperson, today, allowed, readOnly = false }: {
  proposal?: { id: string; revision: number; intake: Intake }
  me: string; salesperson: string; today: string; allowed: string[]; readOnly?: boolean
}) {
  const start: Intake = proposal?.intake ?? { ...EMPTY_INTAKE, salesperson_name: salesperson, date_of_call: today }
  const memory = proposal ? inputsKey(proposal.id) : newInputsKey(me)
  const [values, setValues] = useState<Intake>(() => (readOnly ? start : { ...start, ...getKept<Partial<Intake>>(memory) }))
  const [errors, setErrors] = useState<Partial<Record<FieldKey, string>>>({})
  const { busy, error, run } = useAction()
  const router = useRouter()

  // Only the changed fields are kept, so a value saved in another tab is not undone.
  const changed = Object.fromEntries(FIELDS.filter((f) => values[f.key] !== start[f.key]).map((f) => [f.key, values[f.key]]))
  const dirty = !readOnly && Object.keys(changed).length > 0
  const typed = JSON.stringify(changed)
  useEffect(() => keep(memory, dirty ? JSON.parse(typed) : undefined), [memory, dirty, typed])

  function set(key: FieldKey, value: string) {
    setValues((v) => ({ ...v, [key]: value }))
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }))
  }

  function submit(event: React.FormEvent) {
    event.preventDefault()
    const parsed = intakeSchema.safeParse(values)
    if (!parsed.success) {
      const found: Partial<Record<FieldKey, string>> = {}
      for (const issue of parsed.error.issues) found[issue.path[0] as FieldKey] ??= issue.message
      setErrors(found)
      document.getElementById(Object.keys(found)[0])?.focus()
      return
    }
    if (proposal) run(() => saveInputs(proposal.id, proposal.revision, parsed.data), { success: "Inputs saved", then: () => { setValues(parsed.data); keep(memory, undefined) } })
    else run(() => createProposal(parsed.data), { then: (id) => { keep(memory, undefined); router.push(`/proposals/${id}/inputs`) } })
  }

  const email = values.client_email.trim().toLowerCase()
  const notAllowed = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) && !allowed.includes(email)
  const future = values.date_of_call > today

  return (
    <form onSubmit={submit} noValidate className="grid gap-8">
      {!proposal && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-muted-foreground text-sm">Fill in what you know from the call. You can add notes and files on the next page.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => { setValues((v) => ({ ...v, ...SAMPLE })); setErrors({}) }}>Fill with a made-up client</Button>
        </div>
      )}
      {GROUPS.map((group) => (
        <fieldset key={group.title} disabled={busy || readOnly} className="grid gap-5 md:grid-cols-2">
          <legend className="contents">
            <span className="col-span-full"><span className="block font-semibold">{group.title}</span>
              {group.note && !readOnly && <span className="text-muted-foreground block text-sm">{group.note}</span>}</span>
          </legend>
          {group.fields.map((key) => {
            const field = FIELDS.find((f) => f.key === key)!
            const wide = !SHORT.has(key)
            const props = {
              id: key, value: values[key], "aria-invalid": Boolean(errors[key]) || undefined,
              "aria-describedby": `${key}-note`, required: REQUIRED.has(key),
              onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(key, e.target.value),
            }
            return (
              <div key={key} className={cn("grid content-start gap-2", wide && "col-span-full")}>
                <Label htmlFor={key}>{field.label}{REQUIRED.has(key) && <span className="text-muted-foreground font-normal">required</span>}</Label>
                {wide
                  ? <Textarea {...props} rows={group.title === "Terms" ? 2 : 4} className="field-sizing-content min-h-16" />
                  : <Input {...props} type={key === "client_email" ? "email" : key === "date_of_call" ? "date" : "text"} autoComplete="off" />}
                <p id={`${key}-note`} className={cn("text-xs", errors[key] ? "text-destructive" : "text-muted-foreground")}>
                  {values[key].length > field.max ? <span className="text-destructive">{values[key].length.toLocaleString("en")} of {field.max.toLocaleString("en")} characters. Shorten it before you save.</span> : errors[key] ??
                    (key === "client_email" && notAllowed ? <span className="text-warning">This address is not on the allowed list yet. An approver has to add it before you can send.</span>
                      : key === "date_of_call" && future ? <span className="text-warning">This date is in the future. Check it.</span>
                      : readOnly && isBlank(values[key]) ? "Not filled in." : readOnly ? "" : field.hint)}
                </p>
              </div>
            )
          })}
        </fieldset>
      ))}
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      {!readOnly && (!proposal || dirty) && (
        <div className="bg-background/95 sticky bottom-0 -mx-4 flex items-center gap-3 border-t px-4 py-3 backdrop-blur lg:-mx-6 lg:px-6">
          <Button type="submit" disabled={busy}>{busy && <Spinner />}{proposal ? "Save changes" : "Save and continue"}</Button>
          {dirty && <Button type="button" variant="ghost" disabled={busy} onClick={() => { setValues(start); setErrors({}) }}>Discard</Button>}
        </div>
      )}
    </form>
  )
}
