"use client"

import { ClipboardListIcon, XIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { createProposal, fillFromNotes } from "@/app/actions"
import { SiteHeader } from "@/components/layout/site-header"
import { ClientPicker } from "@/components/proposal/client-picker"
import { IntakeForm, REQUIRED, type Hint } from "@/components/proposal/intake-form"
import { FillSummary, NO_NOTES, NotesPanel, type Notes, type Summary } from "@/components/proposal/notes-panel"
import { useIntake } from "@/components/proposal/use-intake"
import { getKept, keep, newInputsKey, newNotesKey } from "@/components/unsaved"
import { useAction } from "@/components/use-action"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { useWide } from "@/hooks/use-wide"
import type { Fill, Filled, Left } from "@/lib/notes/fill"
import { EMPTY_INTAKE, FIELDS, isBlank, type FieldKey } from "@/lib/proposal/fields"
import type { Known } from "@/lib/clients"
import type { Client, Intake } from "@/lib/types"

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

/** What the last fill did. `before` is what each field held, so Undo can put it back. */
type Done = { about: boolean; instructions: boolean; fields: Partial<Record<FieldKey, Filled>>; left: Partial<Record<FieldKey, Left>>; before: Partial<Intake>; kept: FieldKey[] }
type Kept = { notes: Notes; done: Done | null; open: boolean }

const detailsOf = (c: Client): Partial<Intake> => ({ client_name: c.client_name, client_email: c.email, company_name: c.company_name })

export function NewProposal({ me, salesperson, today, clients, known, picked }: {
  me: string; salesperson: string; today: string; clients: Client[]; known: Known[]
  /** The client whose "New proposal" button was pressed. */
  picked: Client | null
}) {
  const [start] = useState<Intake>(() => ({ ...EMPTY_INTAKE, salesperson_name: salesperson, date_of_call: today }))
  const intake = useIntake({ start, memory: newInputsKey(me) })
  const memory = newNotesKey(me)
  const [{ notes, done, open }, setState] = useState<Kept>(() => getKept<Kept>(memory) ?? { notes: NO_NOTES, done: null, open: false })
  const change = (some: Partial<Kept>) => setState((s) => ({ ...s, ...some }))
  const setNotes = (next: (n: Notes) => Notes) => setState((s) => ({ ...s, notes: next(s.notes) }))
  const filling = useAction()
  const wide = useWide()
  const opener = useRef<HTMLButtonElement>(null)

  const hasNotes = Boolean(notes.text.trim() || notes.files.length)
  useEffect(() => keep(memory, hasNotes || done ? { notes, done, open } : undefined), [memory, hasNotes, notes, done, open])

  const router = useRouter()
  useEffect(() => {
    if (!picked) return
    // Never put one client's name on notes that were being typed for another.
    if (intake.dirty || hasNotes) toast.info("You have a proposal here that is not saved yet. Save or discard it, then choose the client.", { duration: 10_000 })
    else intake.merge(detailsOf(picked))
    router.replace("/proposals/new", { scroll: false })
    // Only when the page opens with a client in its address.
  }, [picked])

  const pieces = () => [...(notes.text.trim() ? [{ name: "Call notes", text: notes.text }] : []), ...notes.files]

  function show(next: boolean) {
    change({ open: next })
    if (!next) opener.current?.focus()
  }

  /** Puts the answer in, but never over something the person typed or corrected, also while Claude was reading. */
  function apply(fill: Fill) {
    const now = intake.latest.current
    const mine = (key: FieldKey) => now[key] !== start[key] && now[key] !== done?.fields[key]?.value
    const keys = Object.keys(fill.fields) as FieldKey[]
    const put = keys.filter((k) => !mine(k))
    intake.merge(Object.fromEntries(put.map((k) => [k, fill.fields[k]!.value])))
    setState((s) => ({
      ...s, open: wide ? s.open : false,
      done: {
        about: fill.about, instructions: fill.instructions, left: fill.left,
        fields: Object.fromEntries(put.map((k) => [k, fill.fields[k]!])),
        before: Object.fromEntries(put.map((k) => [k, s.done?.before[k] ?? now[k]])),
        kept: keys.filter((k) => mine(k) && now[k] !== fill.fields[k]!.value),
      },
    }))
  }

  /** Only fields that still hold exactly what the fill put there. Corrections stay. */
  function undo() {
    if (!done) return
    const back = (Object.keys(done.fields) as FieldKey[]).filter((k) => intake.values[k] === done.fields[k]!.value)
    intake.merge(Object.fromEntries(back.map((k) => [k, done.before[k] ?? start[k]])))
    change({ done: null })
  }

  function go(key: FieldKey) {
    if (!wide) change({ open: false })
    requestAnimationFrame(() => {
      const field = document.getElementById(key)
      field?.scrollIntoView({ behavior: "smooth", block: "center" })
      field?.focus({ preventScroll: true })
    })
  }

  const hints: Partial<Record<FieldKey, Hint>> = {}
  const look: FieldKey[] = []
  for (const { key } of FIELDS) {
    const filled = done?.fields[key], left = done?.left[key], value = intake.values[key]
    if (filled && filled.value === value) {
      const check = [...filled.notes, ...(filled.line && filled.cut ? [`Copied from: “${filled.line}”. Check that nothing important is left out.`] : [])]
      hints[key] = check.length ? { needsLook: true, body: check.map((c) => <p key={c}>{c}</p>) }
        : { needsLook: false, body: filled.line ? `Copied from: “${filled.line}”` : key === "proposed_timeline" || key === "estimated_pricing" ? "Copied word for word from your notes" : "From your notes" }
      if (check.length) look.push(key)
    } else if (left && (isBlank(value) || (key === "date_of_call" && value === start[key]))) {
      const needed = REQUIRED.has(key) ? " Needed to save." : key === "client_needs_summary" ? " Needed to write the draft." : key === "date_of_call" ? "" : " The draft will mark it as To confirm."
      const choose = left.options.length > 0
      const needsLook = choose || REQUIRED.has(key) || key === "client_needs_summary" || key === "date_of_call" || !left.why.startsWith("Not in your notes")
      hints[key] = {
        needsLook,
        body: <>{left.why}{!choose && needed}
          {choose && <div className="mt-1.5 flex flex-wrap gap-1.5">{left.options.map((o) => (
            <Button key={o} type="button" size="xs" variant="outline" className="text-foreground h-auto min-h-6 max-w-full py-1 text-left whitespace-normal" onClick={() => intake.set(key, o)}>{o}</Button>
          ))}</div>}</>,
      }
      if (needsLook) look.push(key)
    }
  }
  const summary: Summary | null = done && { about: done.about, instructions: done.instructions, filled: Object.keys(done.fields).length, look, kept: done.kept }

  const heading = <>Fill from notes</>
  const intro = "Paste or type anything from the call. It is sorted into the form, and you check it before you save."
  const panel = (title: React.ReactNode) => (
    <NotesPanel title={title} notes={notes} onNotes={setNotes} filling={filling.busy} error={filling.error} summary={summary} onUndo={undo} onGo={go}
      onFill={() => filling.run(() => fillFromNotes(pieces()), { quiet: true, then: apply })} />
  )

  return (
    <>
      <SiteHeader title="New proposal">
        <Button ref={opener} type="button" size="sm" variant="outline" aria-expanded={open} aria-controls="notes-panel" onClick={() => show(!open)}><ClipboardListIcon />Fill from notes</Button>
      </SiteHeader>
      <div className="flex flex-1">
        <div className="flex min-w-0 flex-1 flex-col px-4 pt-4 lg:px-6 lg:pt-6">
          {summary && !(open && wide) && (
            <div role="status" className="mb-8 flex flex-wrap items-start justify-between gap-3 border-b pb-5">
              <FillSummary summary={summary} onGo={go} />
              <div className="flex gap-1"><Button type="button" size="sm" variant="ghost" onClick={() => show(true)}>See notes</Button><Button type="button" size="sm" variant="ghost" onClick={undo}>Undo</Button></div>
            </div>
          )}
          <div className="flex-1 [&>form]:h-full">
            <IntakeForm isNew intake={intake} onDiscard={() => change({ notes: NO_NOTES, done: null })} known={known}
              extra={hasNotes ? "the notes and files in Fill from notes" : undefined} extraSaved={notes.keepWith} today={today} clients={clients} hints={hints}
              picker={clients.length > 0 && <ClientPicker clients={clients} onPick={(c) => intake.merge(detailsOf(c))} />} hold={filling.busy ? "Reading your notes. You can save when the form is filled." : undefined}
              save={async (values) => {
                const result = await createProposal(values, notes.keepWith ? pieces().map((p, i) => ({ ...p, name: i === 0 && notes.text.trim() ? p.name : `${p.name} (text)` })) : [])
                if (result.ok) keep(memory, undefined)
                return result
              }}
              aside={<Button type="button" variant="ghost" size="sm" disabled={filling.busy} onClick={() => intake.merge(SAMPLE)}>Fill with a made-up client</Button>} />
          </div>
        </div>
        {open && wide && (
          <aside id="notes-panel" aria-label="Fill from notes" className="w-[25rem] shrink-0 border-l">
            <div className="sticky top-(--header-height) flex h-[calc(100svh-var(--header-height)-1rem)] flex-col">
              {panel(
                <div className="flex items-start gap-2"><div className="min-w-0 flex-1"><h2 className="font-semibold">{heading}</h2>{!summary && <p className="text-muted-foreground mt-0.5 text-sm">{intro}</p>}</div>
                  <Button type="button" variant="ghost" size="icon-sm" className="-mt-1 -mr-2" aria-label="Close the notes" onClick={() => show(false)}><XIcon /></Button></div>
              )}
            </div>
          </aside>
        )}
        <Sheet open={open && !wide} onOpenChange={show}>
          <SheetContent id="notes-panel" className="w-full gap-0 sm:max-w-md">
            {panel(<SheetHeader className="p-0"><SheetTitle>{heading}</SheetTitle><SheetDescription>{intro}</SheetDescription></SheetHeader>)}
          </SheetContent>
        </Sheet>
      </div>
    </>
  )
}
