"use client"

import { CircleAlertIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { saveInputs } from "@/app/actions"
import { DateField } from "@/components/date-field"
import { inputsKey } from "@/components/unsaved"
import { useAction } from "@/components/use-action"
import { useIntake } from "@/components/proposal/use-intake"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import type { Result } from "@/lib/errors"
import { FIELDS, intakeSchema, isBlank, type FieldKey } from "@/lib/proposal/fields"
import { savedClient } from "@/lib/clients"
import type { Client, Intake } from "@/lib/types"
import { cn } from "@/lib/utils"

const GROUPS: { title: string; note: string; fields: FieldKey[] }[] = [
  { title: "Client", note: "Needed to start.", fields: ["client_name", "client_email", "company_name"] },
  { title: "Call", note: "", fields: ["date_of_call", "salesperson_name", "client_needs_summary"] },
  { title: "Project", note: "Leave a field empty if you do not know yet. The draft will mark it as To confirm.", fields: ["project_scope", "goals_and_objectives", "recommended_services"] },
  { title: "Terms", note: "Claude never writes these. They are printed exactly as you type them.", fields: ["proposed_timeline", "estimated_pricing"] },
]
const SHORT = new Set<FieldKey>(["client_name", "client_email", "company_name", "date_of_call", "salesperson_name"])
export const REQUIRED = new Set<FieldKey>(["client_name", "client_email", "company_name"])

/**
 * Twelfths of the row, by the width of the form itself, so it also fits beside a panel. On very
 * wide screens the long boxes stand next to each other instead of stretching into long lines.
 */
const HALF = "@xl:col-span-6", THIRD = "@xl:col-span-4"
const SPAN: Partial<Record<FieldKey, string>> = {
  client_name: THIRD, client_email: THIRD, company_name: THIRD,
  date_of_call: `${HALF} @[80rem]:col-span-3`, salesperson_name: `${HALF} @[80rem]:col-span-3`, client_needs_summary: "@[80rem]:col-span-6",
  project_scope: "@[80rem]:col-span-4", goals_and_objectives: `${HALF} @[80rem]:col-span-4`, recommended_services: `${HALF} @[80rem]:col-span-4`,
  proposed_timeline: HALF, estimated_pricing: HALF,
}

/** What to say under a field after a fill, and whether it needs a look. */
export type Hint = { needsLook: boolean; body: React.ReactNode }

type Saved = Pick<Client, "email" | "company_name">[]

export function IntakeForm({ intake, today, clients, save, isNew = false, readOnly = false, hold, hints = {}, onDiscard, aside, picker }: {
  intake: ReturnType<typeof useIntake>; today: string; clients: Saved
  save: (values: Intake) => Promise<Result<unknown>>
  isNew?: boolean; readOnly?: boolean
  /** Why saving has to wait, if it does. */
  hold?: string; hints?: Partial<Record<FieldKey, Hint>>; onDiscard?: () => void; aside?: React.ReactNode; picker?: React.ReactNode
}) {
  const { values, dirty } = intake
  const [errors, setErrors] = useState<Partial<Record<FieldKey, string>>>({})
  const { busy, error, run } = useAction()
  const router = useRouter()

  function set(key: FieldKey, value: string) {
    intake.set(key, value)
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }))
  }

  function submit(event: React.FormEvent) {
    event.preventDefault()
    if (hold) return
    const parsed = intakeSchema.safeParse(values)
    if (!parsed.success) {
      const found: Partial<Record<FieldKey, string>> = {}
      for (const issue of parsed.error.issues) found[issue.path[0] as FieldKey] ??= issue.message
      setErrors(found)
      document.getElementById(Object.keys(found)[0])?.focus()
      return
    }
    run(() => save(parsed.data), isNew
      ? { then: (id) => { intake.saved(); router.push(`/proposals/${id}/inputs`) } }
      : { success: "Inputs saved", then: () => intake.saved(parsed.data) })
  }

  const complete = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(values.client_email.trim()) && !isBlank(values.company_name)
  const saved = complete && Boolean(savedClient(clients, values))
  const future = values.date_of_call > today

  return (
    <form onSubmit={submit} noValidate className="@container flex min-h-full flex-col">
      <div className="grid flex-1 content-start gap-10 pb-8">
        {GROUPS.map((group) => (
          <fieldset key={group.title} disabled={busy || readOnly} className="grid gap-x-8 gap-y-4 @4xl:grid-cols-[13rem_minmax(0,1fr)]">
            <legend className="contents">
              <span><span className="block font-semibold">{group.title}</span>
                {group.note && !readOnly && <span className="text-muted-foreground mt-0.5 block text-sm text-pretty">{group.note}</span>}
                {group.title === "Client" && picker && <span className="mt-3 block">{picker}</span>}</span>
            </legend>
            <div className="grid gap-x-4 gap-y-5 @xl:grid-cols-12">
              {group.fields.map((key) => {
                const field = FIELDS.find((f) => f.key === key)!
                const hint = errors[key] ? undefined : hints[key]
                const over = values[key].length > field.max
                const props = {
                  id: key, value: values[key], "aria-invalid": Boolean(errors[key]) || over || undefined, "aria-describedby": `${key}-note`,
                  className: cn(hint?.needsLook && "border-warning dark:border-warning"),
                }
                const onChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(key, e.target.value)
                return (
                  <div key={key} className={cn("grid min-w-0 content-start gap-2 @xl:col-span-12", SPAN[key])}>
                    <Label htmlFor={key}>{field.label}{REQUIRED.has(key) && <span className="text-muted-foreground font-normal">required</span>}</Label>
                    {!SHORT.has(key)
                      ? <Textarea {...props} onChange={onChange} rows={group.title === "Terms" ? 2 : 4} className={cn("field-sizing-content", group.title === "Terms" ? "min-h-16" : "min-h-24", props.className)} />
                      : key === "date_of_call" ? <DateField {...props} today={today} onChange={(v) => set(key, v)} />
                      : <Input {...props} onChange={onChange} required={REQUIRED.has(key)} type={key === "client_email" ? "email" : "text"} autoComplete="off" />}
                    <div id={`${key}-note`} className={cn("text-xs", over || errors[key] ? "text-destructive" : "text-muted-foreground")}>
                      {over ? `${values[key].length.toLocaleString("en")} of ${field.max.toLocaleString("en")} characters. Shorten it before you save.`
                        : errors[key] ??
                          (key === "date_of_call" && future ? <span className="text-warning">This date is in the future. Check it.</span>
                            : hint ? <div className={cn("flex gap-1.5", hint.needsLook && "text-warning")}>{hint.needsLook && <CircleAlertIcon className="mt-px size-3.5 shrink-0" aria-hidden />}<div className="min-w-0 [overflow-wrap:anywhere]">{hint.body}</div></div>
                            : readOnly && isBlank(values[key]) ? "Not filled in." : readOnly ? ""
                            : key === "client_email" && complete ? (saved ? "A saved client." : "A new client. The approver confirms this address.")
                            : field.hint)}
                    </div>
                  </div>
                )
              })}
            </div>
          </fieldset>
        ))}
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      </div>
      {!readOnly && (isNew || dirty) && (
        <div className="bg-background/95 sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-2 border-t px-4 py-3 backdrop-blur lg:-mx-6 lg:px-6">
          <Button type="submit" disabled={busy || Boolean(hold)}>{busy && <Spinner />}{isNew ? "Save and continue" : "Save changes"}</Button>
          {dirty && <Button type="button" variant="ghost" disabled={busy || Boolean(hold)} onClick={() => { intake.reset(); setErrors({}); onDiscard?.() }}>Discard</Button>}
          {hold && <span className="text-muted-foreground text-sm">{hold}</span>}
          {!dirty && <div className="ml-auto empty:hidden">{aside}</div>}
        </div>
      )}
    </form>
  )
}

/** The inputs of a saved proposal. */
export function SavedInputs({ proposal, today, clients, readOnly }: {
  proposal: { id: string; revision: number; intake: Intake }; today: string; clients: Saved; readOnly: boolean
}) {
  const intake = useIntake({ start: proposal.intake, memory: inputsKey(proposal.id), readOnly })
  return <IntakeForm intake={intake} today={today} clients={clients} readOnly={readOnly} save={(values) => saveInputs(proposal.id, proposal.revision, values)} />
}
