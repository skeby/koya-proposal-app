"use client"

import { InfoIcon, TriangleAlertIcon } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useId, useState } from "react"
import { createPortal } from "react-dom"
import { toast } from "sonner"
import { saveInputs } from "@/app/actions"
import { Confirm } from "@/components/confirm"
import { DateField } from "@/components/date-field"
import { Ago } from "@/components/time"
import { SaveBar } from "@/components/save-bar"
import { inputsKey } from "@/components/unsaved"
import { useAction } from "@/components/use-action"
import { PriceField, priceBox } from "@/components/proposal/price-field"
import { useClientCheck, type FirstCheck } from "@/components/proposal/use-client-check"
import { useIntake } from "@/components/proposal/use-intake"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import type { Result } from "@/lib/errors"
import { EMAIL, FIELDS, intakeSchema, isBlank, type FieldKey } from "@/lib/proposal/fields"
import { priceFields } from "@/lib/proposal/price"
import { inWords } from "@/lib/proposal/review"
import type { ClientCheck } from "@/lib/clients"
import { STATUS } from "@/lib/proposal/status"
import { odd } from "@/lib/proposal/terms"
import type { Intake } from "@/lib/types"
import { cn } from "@/lib/utils"

const GROUPS: { title: string; note: string; fields: FieldKey[] }[] = [
  { title: "Client", note: "Needed to start.", fields: ["client_name", "client_email", "company_name"] },
  { title: "Call", note: "", fields: ["date_of_call", "salesperson_name", "client_needs_summary"] },
  { title: "Project", note: "Leave a field empty if you do not know yet. The draft will mark it as To confirm.", fields: ["project_scope", "goals_and_objectives", "recommended_services"] },
  { title: "Terms", note: "These are never rewritten. They are printed as they stand here.", fields: ["proposed_timeline", "estimated_pricing"] },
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

export function IntakeForm({ intake, today, check = null, save, isNew = false, readOnly = false, hold, hints = {}, onDiscard, aside, foot, picker, saidAfter, extra, extraSaved, id = null }: {
  intake: ReturnType<typeof useIntake>; today: string
  /** Whether the client is saved, as the page knows it. */
  check?: FirstCheck | null
  save: (values: Intake) => Promise<Result<unknown>>
  /** What to say once it is saved. */
  saidAfter?: (answer: unknown) => string
  isNew?: boolean; readOnly?: boolean
  /** Where the bar to save goes, if more than this form is on the page. Without it, the bar ends the form. */
  foot?: HTMLElement | null
  /** The proposal this form belongs to. It is not pointed out as another one for the same client. */
  id?: string | null
  /** Something else that is cleared with the form, such as "the notes", and whether it is saved with it. */
  extra?: string; extraSaved?: boolean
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
      const [first] = Object.keys(found)
      const box = document.getElementById(first === "estimated_pricing" ? priceBox(first, values.estimated_pricing) : first)
      // To the middle of the page, so the bar at the bottom does not cover it.
      box?.scrollIntoView({ block: "center" })
      box?.focus({ preventScroll: true })
      return
    }
    run(() => save(parsed.data), isNew
      ? { then: (id) => { intake.saved(); router.push(`/proposals/${id}/inputs`) } }
      : { then: (answer) => { intake.saved(parsed.data); toast.success(saidAfter?.(answer) ?? "Inputs saved") } })
  }

  const [focused, setFocused] = useState<string | null>(null)
  const formId = useId(), atTheFoot = (bar: React.ReactNode) => (foot === undefined ? bar : foot && createPortal(bar, foot))
  const complete = EMAIL.test(values.client_email.trim()) && !isBlank(values.company_name)
  const client = useClientCheck(values.client_email, values.company_name, id, check), others = (complete && client?.others) || []
  const already = client?.same ?? [], open = already[0] && already[0].status !== "sent"
  /** What looks unusual, once the person has left the field. */
  const unusual = (key: FieldKey) => (readOnly || focused === key ? null : odd(key, values[key]))

  return (
    <form id={formId} onSubmit={submit} noValidate className="@container flex min-w-0 flex-1 flex-col">
      <div className={cn("grid flex-1 content-start gap-10", foot === undefined && "pb-8")}>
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
                const strange = unusual(key) ?? (key === "client_email" && others.length ? `${values.company_name.trim()} is saved with ${others.join(", ")}. Check that this address is right too.` : null)
                // What is refused is red, so it is not amber at the same time.
                const look = !errors[key] && Boolean(hint?.needsLook || strange)
                const props = {
                  id: key, value: values[key], "aria-invalid": Boolean(errors[key]) || over || undefined, "aria-describedby": `${key}-note`,
                  className: cn(look && "border-warning/60 dark:border-warning/60"),
                }
                const watch = { onFocus: () => setFocused(key), onBlur: () => setFocused(null) }
                const onChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(key, e.target.value)
                const isPrice = key === "estimated_pricing"
                return (
                  <div key={key} {...watch} className={cn("grid min-w-0 content-start gap-2 @xl:col-span-12", SPAN[key])}>
                    {!isPrice && <Label htmlFor={key}>{field.label}{REQUIRED.has(key) && <span className="text-muted-foreground font-normal">required</span>}</Label>}
                    {isPrice ? <PriceField id={key} value={values[key]} onChange={(v) => set(key, v)} invalid={Boolean(errors[key])} warn={look} describedBy={`${key}-note`} />
                      : !SHORT.has(key)
                      ? <Textarea {...props} onChange={onChange} rows={group.title === "Terms" ? 2 : 4} className={cn("field-sizing-content", group.title === "Terms" ? "min-h-16" : "min-h-24", props.className)} />
                      : key === "date_of_call" ? <DateField {...props} today={today} onChange={(v) => set(key, v)} />
                      : <Input {...props} onChange={onChange} required={REQUIRED.has(key)} type={key === "client_email" ? "email" : "text"} autoComplete="off" />}
                    <div id={`${key}-note`} className={cn("text-xs", over || errors[key] ? "text-destructive" : "text-muted-foreground")}>
                      {over ? `${values[key].length.toLocaleString("en")} of ${field.max.toLocaleString("en")} characters. Shorten it before you save.`
                        : errors[key] ??
                          (strange ? <span className="text-warning flex gap-1.5"><TriangleAlertIcon className="mt-px size-3.5 shrink-0" aria-hidden /><span className="min-w-0 [overflow-wrap:anywhere]">{strange}</span></span>
                            : hint ? <div className={cn("flex gap-1.5", hint.needsLook && "text-warning")}>{hint.needsLook && <TriangleAlertIcon className="mt-px size-3.5 shrink-0" aria-hidden />}<div className="min-w-0 [overflow-wrap:anywhere]">{hint.body}</div></div>
                            : readOnly && isBlank(values[key]) ? "Not filled in." : readOnly ? ""
                            : key === "client_email" && complete && client ? (client.saved ? "A saved client." : "A new client. The approver confirms this address.")
                            : isPrice && priceFields(values[key]).amount ? <>Printed as “{values[key].trim()}”</>
                            : field.hint)}
                    </div>
                  </div>
                )
              })}
              {group.title === "Client" && already.length > 0 && (
                <p role="status" className={cn("flex gap-2 rounded-lg border px-3 py-2.5 text-sm @xl:col-span-12", open && "border-warning/40")}>
                  {open ? <TriangleAlertIcon className="text-warning mt-0.5 size-4 shrink-0" aria-hidden /> : <InfoIcon className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />}
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    {open ? "There is already a proposal for this client" : "The last proposal for this client was sent"}: <Link href={`/proposals/${already[0].id}`} className="underline underline-offset-4">{already[0].company}</Link>
                    <span className="text-muted-foreground"> ({open && `${STATUS[already[0].status].label}, `}{open && "changed "}<Ago at={already[0].updated} />{client!.known > 1 && `, and ${client!.known - 1} more`})</span>. {open ? "Open it instead, or go on if this is a new project." : ""}
                  </span>
                </p>
              )}
            </div>
          </fieldset>
        ))}
      </div>
      {!readOnly && (isNew || dirty) && atTheFoot(
        <SaveBar>
          {error && <p role="alert" className="text-destructive w-full text-sm">{error}</p>}
          <Button type="submit" form={formId} disabled={busy || Boolean(hold)}>{busy && <Spinner />}{isNew ? "Save and continue" : "Save changes"}</Button>
          {(dirty || extra) && (
            <Confirm busy={false} danger title={isNew ? "Discard this proposal?" : "Discard your changes?"} action="Discard"
              description={isNew ? `Everything you typed is cleared${extra ? `, with ${extra}` : ""}. This cannot be undone.` : "The form goes back to what was last saved. This cannot be undone."}
              trigger={<Button type="button" variant="ghost" disabled={busy || Boolean(hold)}>Discard</Button>}
              onConfirm={(close) => { intake.reset(); setErrors({}); onDiscard?.(); close() }} />
          )}
          {extra && extraSaved && !hold && <span className="text-muted-foreground text-sm">Saves {extra} too.</span>}
          {hold && <span className="text-muted-foreground text-sm">{hold}</span>}
          {!dirty && !extra && <div className="ml-auto empty:hidden">{aside}</div>}
        </SaveBar>
      )}
    </form>
  )
}

type Saved = {
  proposal: { id: string; revision: number; intake: Intake }; today: string; check: ClientCheck; readOnly: boolean
}
/**
 * The inputs of a saved proposal, with something beside them that is below them on a phone. The bar to save ends the page and not the
 * form, so nothing shows below it. The form starts again after each save. What is beside it does not, so nothing typed there is lost.
 */
export function SavedInputs({ children, ...props }: Saved & { children: React.ReactNode }) {
  const [foot, setFoot] = useState<HTMLElement | null>(null)
  return (
    <div className="flex flex-1 flex-col">
      <div className="grid flex-1 content-start gap-10 pb-8 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <SavedForm key={JSON.stringify(props.proposal.intake)} {...props} foot={foot} />
        {children}
      </div>
      <div ref={setFoot} className="contents" />
    </div>
  )
}
function SavedForm({ proposal, today, check, readOnly, foot }: Saved & { foot: HTMLElement | null }) {
  const intake = useIntake({ start: proposal.intake, memory: inputsKey(proposal.id), readOnly })
  return <IntakeForm intake={intake} today={today} check={{ ...check, email: proposal.intake.client_email, company: proposal.intake.company_name }} readOnly={readOnly} id={proposal.id} foot={foot} save={(values) => saveInputs(proposal.id, proposal.revision, values)}
    saidAfter={(named) => (named as string[]).length ? `Inputs saved, and the name updated in ${inWords(named as string[])}` : "Inputs saved"} />
}
