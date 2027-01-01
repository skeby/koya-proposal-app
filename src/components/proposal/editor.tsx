"use client"

import { ChevronDownIcon, CircleCheckIcon, CircleDashedIcon, HistoryIcon, MessageSquareWarningIcon, RefreshCwIcon, TriangleAlertIcon } from "lucide-react"
import dynamic from "next/dynamic"
import Link from "next/link"
import { useEffect, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { regenerateSection, restoreSection, saveSection } from "@/app/actions"
import { Confirm } from "@/components/confirm"
import { CheckButton, GenerateButton } from "@/components/proposal/actions"
import { Paper, TextBlocks } from "@/components/proposal/paper"
import { SubmitDialog, type ShownPlan } from "@/components/proposal/submit-dialog"
import { Ago } from "@/components/time"
import { getKept, keep, sectionsKey } from "@/components/unsaved"
import { useAction } from "@/components/use-action"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { Spinner } from "@/components/ui/spinner"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cannotPrint } from "@/lib/pdf/letters"
import { buildDocument, missingFields } from "@/lib/proposal/document"
import { FIELD_LABEL, SECTION_NEEDS, SECTIONS, type SectionKey } from "@/lib/proposal/fields"
import { sourceOf } from "@/lib/proposal/quote"
import { tidy } from "@/lib/proposal/rich"
import { changesInWords, checkSections, currentCheck, inWords, oddInputs, pointsToCheck, sectionText, straightFromForm, type CurrentSections, type SectionCheck } from "@/lib/proposal/review"
import type { Material, Proposal, Sections, SectionVersion } from "@/lib/types"
import { cn } from "@/lib/utils"

// The editor is the largest part of this page and nobody sees it before a section is opened, so it is loaded apart.
const loadSectionText = () => import("@/components/proposal/section-text")
const SectionText = dynamic(() => loadSectionText().then((m) => m.SectionText), { ssr: false, loading: () => <div className="h-42 rounded-md border" /> })

type Props = {
  proposal: Proposal; sections: CurrentSections; versions: SectionVersion[]; materials: Material[]
  /** Addresses in the notes, if the one in the form is not among them. */
  addresses: string[]
  /** Only of the people who wrote a version that is shown here. */
  names: Record<string, string>; me: string; feedback: { name: string; comment: string; at: string } | null
  /** Who can approve it. */
  plan: ShownPlan
  /** Other addresses this company is saved with, if the one in the form is new. */
  others: string[]
}

/** Typed text, and the version it was typed on. If someone saves a newer one meanwhile, it is not overwritten without asking. */
type Edit = { text: string; base: number }

const SOURCE = { draft: "Full draft", regenerate: "Regenerated", edit: "Edited", restore: "Restored", rename: "Name updated", form: "From the form" }

export function Editor({ proposal, sections, versions, materials, addresses, names, me, feedback, plan, others }: Props) {
  const [open, setOpen] = useState<SectionKey | null>(null)
  const memory = sectionsKey(proposal.id)
  const [edits, setEdits] = useState<Partial<Record<SectionKey, Edit>>>(() => getKept(memory) ?? {})
  const [view, setView] = useState("sections")

  const live = useMemo(() => {
    const merged: CurrentSections = {}
    for (const { key } of SECTIONS) {
      const saved = sections[key]
      if (saved) merged[key] = edits[key] ? { ...saved, content: edits[key].text, instruction: null } : saved
    }
    return merged
  }, [sections, edits])
  const doc = useMemo(
    () => buildDocument({ intake: proposal.intake, sections: sectionText(live) }),
    [proposal.intake, live]
  )
  // What is saved decides whether it can go for approval; what is typed only changes the preview.
  const saved = useMemo(() => checkSections(proposal.intake, materials, sections, proposal.inputs_hash, proposal.old_names), [proposal, materials, sections])
  const shown = useMemo(() => checkSections(proposal.intake, materials, live, proposal.inputs_hash, proposal.old_names), [proposal, materials, live])
  const missing = missingFields(proposal.intake)
  const dirty = Object.keys(edits).length > 0

  useEffect(() => keep(memory, dirty ? edits : undefined), [memory, dirty, edits])

  function show(key: SectionKey) {
    setView("sections")
    setOpen(key)
    requestAnimationFrame(() => document.getElementById(`section-${key}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" }))
  }
  const setEdit = (key: SectionKey, value: string | undefined, onNewest = false) =>
    setEdits((e) => {
      const next = { ...e }
      const newest = sections[key]!.version
      if (value === undefined || value === sections[key]!.content) delete next[key]
      else next[key] = { text: value, base: onNewest ? newest : e[key]?.base ?? newest }
      return next
    })

  // The navbar holds the main action on wide screens; phones have it above the sections.
  const [navbar, setNavbar] = useState<HTMLElement | null>(null)
  useEffect(() => { setNavbar(document.getElementById("page-action")); void loadSectionText().catch(() => {}) }, [])
  const current = currentCheck(proposal)
  // A new key when the text or the check changes: "I checked these points" must not carry over to other points.
  const submit = <SubmitDialog key={`${proposal.revision} ${current?.at}`} proposal={proposal} missing={missing} points={pointsToCheck(proposal, sections, saved, addresses, materials)} unsaved={dirty} plan={plan} others={others} />

  return (
    <Tabs value={view} onValueChange={setView}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <TabsList className="lg:hidden"><TabsTrigger value="sections">Sections</TabsTrigger><TabsTrigger value="preview">Preview</TabsTrigger></TabsList>
        <p className="text-muted-foreground hidden text-sm lg:block">Open a section to edit it. The preview updates as you type.</p>
        <div className="ml-auto lg:hidden">{submit}</div>
        {navbar && createPortal(submit, navbar)}
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <TabsContent value="sections" forceMount className="mt-0 grid min-w-0 gap-4 data-[state=inactive]:hidden lg:data-[state=inactive]:grid">
          {feedback && (
            <Alert><MessageSquareWarningIcon /><AlertDescription>
              <p className="text-foreground font-medium">{feedback.name} asked for changes <span className="text-muted-foreground font-normal"><Ago at={feedback.at} /></span></p>
              <p className="whitespace-pre-line">{feedback.comment}</p>
            </AlertDescription></Alert>
          )}
          <Attention missing={missing} check={current} raw={straightFromForm(sections)} checks={shown} proposal={proposal} texts={sectionText(live)} addresses={addresses} materials={materials} onOpen={show} />
          <ol className="divide-y rounded-lg border">
            {SECTIONS.map(({ key, title }, i) => (
              <SectionRow key={key} number={i + 1} title={title} sectionKey={key} proposal={proposal}
                saved={sections[key]!} edit={edits[key]} check={shown.find((c) => c.key === key)!}
                gap={(SECTION_NEEDS[key] ?? []).filter((f) => missing.includes(f)).map((f) => FIELD_LABEL[f])}
                open={open === key} onToggle={() => setOpen(open === key ? null : key)} onEdit={(v, onNewest) => setEdit(key, v, onNewest)}
                versions={versions.filter((v) => v.section === key)} names={names} me={me} />
            ))}
          </ol>
        </TabsContent>
        <TabsContent value="preview" forceMount className="mt-0 min-w-0 data-[state=inactive]:hidden lg:sticky lg:top-28 lg:data-[state=inactive]:block">
          <div className="overflow-auto rounded-lg border lg:max-h-[calc(100svh-8.75rem)]"><Paper doc={doc} active={open} /></div>
        </TabsContent>
      </div>
    </Tabs>
  )
}

function Attention({ missing, check, raw, checks, proposal, texts, addresses, materials, onOpen }: {
  texts: Sections; addresses: string[]; materials: Material[]; raw: SectionKey[]
  missing: ReturnType<typeof missingFields>; check: Proposal["input_check"]; checks: SectionCheck[]; proposal: Proposal; onOpen: (k: SectionKey) => void
}) {
  const flagged = checks.filter((c) => c.warnings.length)
  const changes = changesInWords(checks), stale = checks.filter((c) => c.changed.length)
  const strange = oddInputs(proposal.intake)
  const holes = cannotPrint({ intake: proposal.intake, sections: texts })
  const count = raw.length + missing.length + flagged.length + changes.length + strange.length + (check?.conflicts.length ?? 0) + holes.length + addresses.length
  const link = (key: SectionKey) => <button type="button" className="underline underline-offset-4" onClick={() => onOpen(key)}>{SECTIONS.find((s) => s.key === key)!.title}</button>
  const questions = check?.questions ?? []
  if (check && !count && !questions.length && !check.instructions_in_material) {
    return <p className="flex items-center gap-2 rounded-lg border px-4 py-3 text-sm"><CircleCheckIcon className="text-success size-4 shrink-0" />Nothing is missing, and no figure or claim was flagged. Read it through before you send it for approval.</p>
  }
  const inputs = `/proposals/${proposal.id}/inputs`
  return (
    <section aria-label="Before approval" className="grid gap-4 rounded-lg border p-4 text-sm">
      <h2 className="font-semibold">Before approval</h2>
      {!check && (
        <div className="grid justify-items-start gap-2"><div><h3 className="text-warning font-medium">The form and the notes have not been compared yet</h3>
          <p>Check them now to see where they disagree.</p></div>
          <CheckButton id={proposal.id} /></div>
      )}
      {raw.length > 0 && (
        <div><h3 className="text-warning font-medium">Not edited yet</h3>
          <p>{raw.map((key, i) => <span key={key}>{i > 0 && ", "}{link(key)}</span>)}. This text comes straight from the form. Read it the way the client will, and change what does not fit.</p></div>
      )}
      {missing.length > 0 && (
        <div><h3 className="text-warning font-medium">To confirm with the client</h3>
          <p>{missing.map((f) => FIELD_LABEL[f]).join(", ")}. <Link href={`${inputs}#${missing[0]}`} className="underline underline-offset-4">Add in Inputs</Link></p></div>
      )}
      {strange.length > 0 && (
        <div><h3 className="text-warning font-medium">Check in the form</h3>
          <ul className="mt-1 grid gap-1">{strange.map((o) => <li key={o.field}><Link href={`${inputs}#${o.field}`} className="underline underline-offset-4">{FIELD_LABEL[o.field]}</Link>: “{o.text}”. {o.reason}</li>)}</ul></div>
      )}
      {addresses.length > 0 && (
        <div><h3 className="text-warning font-medium">The notes have another email address</h3>
          <p>The form says {proposal.intake.client_email}, the notes say {addresses.join(", ")}. A wrong address sends the proposal to someone else. <Link href={`${inputs}#client_email`} className="underline underline-offset-4">Check in Inputs</Link></p></div>
      )}
      {check && check.conflicts.length > 0 && (
        <div><h3 className="text-warning font-medium">The form and the material disagree</h3>
          <ul className="mt-1 grid gap-1">{check.conflicts.map((c, i) => {
            const from = sourceOf(c.material_says, materials)
            return <li key={i}><span className="font-medium">{c.topic}:</span> the form says “{c.form_says}”, and {from ? <Link href={`${inputs}#material-${from.id}`} className="underline underline-offset-4">{from.name}</Link> : "the material"} says “{c.material_says}”.</li>
          })}</ul>
          <p className="text-muted-foreground mt-1">The proposal follows the form.</p></div>
      )}
      {check?.instructions_in_material && (
        <div><h3 className="text-warning font-medium">The material contains instructions</h3><p>Some of the text looks like instructions, not notes. It was ignored. Check where it came from.</p></div>
      )}
      {holes.length > 0 && (
        <div><h3 className="text-warning font-medium">Left out of the PDF</h3><p>The PDF cannot print {holes.slice(0, 5).map((w) => `“${w}”`).join(", ")}{holes.length > 5 && " and more"}. The web page shows it. Write it in another way if the PDF matters.</p></div>
      )}
      {flagged.length > 0 && (
        <div><h3 className="text-warning font-medium">Check in the text</h3>
          <ul className="mt-1 grid gap-1">
            {flagged.flatMap((c) => c.warnings.map((w) => <li key={c.key + w.text}>{link(c.key)}: “{w.text}”. {w.reason}</li>))}
          </ul></div>
      )}
      {stale.length > 0 && (
        <div className="grid justify-items-start gap-2"><div><h3 className="text-warning font-medium">Changed since the text was written</h3>
          <ul className="mt-1 grid gap-1">{changes.map(({ what, sections }) => (
            <li key={what}><span className="font-medium first-letter:uppercase inline-block">{what === "inputs" ? "The inputs" : what}</span>: see {sections.map((key, i) => <span key={key}>{i > 0 && ", "}{link(key)}</span>)}</li>
          ))}</ul>
          <p className="text-muted-foreground mt-1">Rewrite these sections, or open one and choose It still fits.</p></div>
          {stale.length > 1 && <GenerateButton proposal={proposal} anyway label="Rewrite all six" variant="outline"
            confirm="Every section is written again from the current inputs. The text you have now stays in each section's history." />}</div>
      )}
      {questions.length > 0 && (
        <div><h3 className="font-medium">Worth asking the client</h3><ul className="mt-1 list-disc space-y-1 pl-4">{questions.map((q, i) => <li key={i}>{q.question}</li>)}</ul></div>
      )}
    </section>
  )
}

const changedLabel = (what: string[]) => { const said = what[0] === "inputs" ? "Inputs" : inWords(what); return said.charAt(0).toUpperCase() + said.slice(1) }

function SectionRow({ number, title, sectionKey, proposal, saved, edit, check, gap, open, onToggle, onEdit, versions, names, me }: {
  number: number; title: string; sectionKey: SectionKey; proposal: Proposal; saved: SectionVersion; edit: Edit | undefined
  check: SectionCheck; gap: string[]; open: boolean; onToggle: () => void; onEdit: (v: string | undefined, onNewest?: boolean) => void
  versions: SectionVersion[]; names: Record<string, string>; me: string
}) {
  const saving = useAction()
  const writing = useAction()
  const [instruction, setInstruction] = useState("")
  const busy = saving.busy || writing.busy
  const text = edit?.text
  const changed = text !== undefined
  const behind = edit && edit.base !== saved.version
  const stale = check.changed.length > 0, terms = check.terms[0], raw = straightFromForm({ [sectionKey]: saved }).length > 0
  const attention = check.warnings.length > 0 || stale || terms || raw
  const by = saved.author_kind !== "person" ? "Drafted" : saved.author_id === me ? "You" : names[saved.author_id] ?? "Someone"
  const state = gap.length ? { Icon: CircleDashedIcon, tone: "text-warning", label: `To confirm: ${gap.join(", ").toLowerCase()}` }
    : attention ? { Icon: TriangleAlertIcon, tone: "text-warning", label: terms ? `Check the ${FIELD_LABEL[terms.field].toLowerCase()}` : stale ? `${changedLabel(check.changed)} changed` : check.warnings.length || !raw ? "Check the text" : "From the form, not edited yet" }
    : { Icon: CircleCheckIcon, tone: "text-success", label: "Ready" }

  const rewrite = (close?: () => void) =>
    writing.run(() => regenerateSection(proposal.id, sectionKey, instruction), {
      success: `${title} rewritten`, then: () => { setInstruction(""); onEdit(undefined); close?.() },
    })

  return (
    <li id={`section-${sectionKey}`} className="scroll-mt-40 lg:scroll-mt-28">
      <button type="button" onClick={onToggle} aria-expanded={open} className="hover:bg-muted/50 flex w-full items-center gap-3 px-4 py-3 text-left">
        {writing.busy ? <Spinner className="size-4 shrink-0" /> : <state.Icon className={cn("size-4 shrink-0", state.tone)} aria-hidden />}
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{number}. {title}</span>
          <span className="text-muted-foreground block truncate text-xs">
            {writing.busy ? "Rewriting this section" : <>{state.label}<span aria-hidden> · </span>{by}, <Ago at={saved.created_at} />{changed && <span className="text-warning"> (unsaved changes)</span>}</>}
          </span>
        </span>
        <ChevronDownIcon className={cn("text-muted-foreground size-4 shrink-0 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div className="grid gap-4 px-4 pb-4">
          <div className="grid gap-2">
            {/* Text that looks the same as the saved one is not a change, so opening or undoing leaves nothing to save. */}
            <SectionText id={`text-${sectionKey}`} label={`${title} text`} value={text ?? saved.content} disabled={busy} onChange={(v) => onEdit(v === tidy(saved.content) ? undefined : v)} />
            {(sectionKey === "timeline" || sectionKey === "pricing") && <p className="text-muted-foreground text-xs">The {sectionKey === "pricing" ? "price" : "timeline"} itself comes from Inputs.</p>}
          </div>
          {saving.error && !behind && <Alert variant="destructive"><AlertDescription>{saving.error}</AlertDescription></Alert>}
          {behind ? (
            <Alert><TriangleAlertIcon className="text-warning" /><AlertDescription>
              <p className="text-foreground font-medium">{saved.author_kind !== "person" ? "A newer version was written" : `${by} saved a newer version`} while you were typing</p>
              <p>Your text is not saved yet. Open History to read the newer version, then choose which to keep.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" disabled={busy} onClick={() => onEdit(text, true)}>Keep mine</Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => onEdit(undefined)}>Use the newer version</Button>
              </div>
            </AlertDescription></Alert>
          ) : (changed || stale) && (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" disabled={busy || !(text ?? saved.content).trim()}
                onClick={() => saving.run(() => saveSection(proposal.id, sectionKey, edit?.base ?? saved.version, text ?? saved.content), { success: `${title} saved`, then: () => onEdit(undefined) })}>
                {saving.busy && <Spinner />}{changed ? "Save" : "It still fits"}
              </Button>
              {changed && (
                <Confirm busy={false} danger title={`Discard your changes to ${title.toLowerCase()}?`} action="Discard" description="The text goes back to the version that was last saved. This cannot be undone."
                  trigger={<Button size="sm" variant="ghost" disabled={busy}>Discard</Button>} onConfirm={(close) => { onEdit(undefined); close() }} />
              )}
              {stale && !changed && <span className="text-muted-foreground text-sm">{changedLabel(check.changed)} changed after this was written. Rewrite it below, edit it, or confirm that it still fits.</span>}
            </div>
          )}
          <div className="grid gap-2 border-t pt-4">
            <Label htmlFor={`ask-${sectionKey}`}>Rewrite this section</Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input id={`ask-${sectionKey}`} value={instruction} maxLength={1000} disabled={busy} placeholder="Shorter, and mention the pilot clinic" onChange={(e) => setInstruction(e.target.value)} />
              {saved.author_kind === "person" || changed ? (
                <Confirm busy={writing.busy} title={`Rewrite ${title.toLowerCase()}?`} action="Rewrite"
                  description={changed ? "Your unsaved changes here will be lost. Save them first if you want them in the history." : "This section has edits made by hand. They stay in the history, so you can restore them."}
                  trigger={<Button size="sm" variant="outline" className="h-9" disabled={busy}><RefreshCwIcon />Regenerate</Button>} onConfirm={rewrite} />
              ) : (
                <Button size="sm" variant="outline" className="h-9" disabled={busy} onClick={() => rewrite()}>{writing.busy ? <Spinner /> : <RefreshCwIcon />}Regenerate</Button>
              )}
            </div>
            {writing.error && <Alert variant="destructive"><AlertDescription>{writing.error} The section was not changed.</AlertDescription></Alert>}
          </div>
          <History title={title} proposal={proposal} current={saved} versions={versions} names={names} me={me} disabled={busy || changed} />
        </div>
      )}
    </li>
  )
}

function History({ title, proposal, current, versions, names, me, disabled }: {
  title: string; proposal: Proposal; current: SectionVersion; versions: SectionVersion[]; names: Record<string, string>; me: string; disabled: boolean
}) {
  const { busy, run } = useAction()
  const [open, setOpen] = useState(false)
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild><Button variant="ghost" size="sm" className="justify-self-start"><HistoryIcon />History ({versions.length})</Button></SheetTrigger>
      <SheetContent className="w-full gap-0 sm:max-w-lg">
        <SheetHeader className="border-b"><SheetTitle>{title} history</SheetTitle><SheetDescription>Restoring adds the old text as a new version. Nothing is deleted.</SheetDescription></SheetHeader>
        <ol className="grid gap-4 overflow-auto p-4">
          {versions.map((v) => (
            <li key={v.id} className="rounded-lg border p-4 text-sm">
              <div className="flex items-start justify-between gap-3">
                <div><p className="font-medium">Version {v.version}{v.version === current.version && " (current)"}</p>
                  <p className="text-muted-foreground text-xs">{SOURCE[v.source]}{v.author_kind === "person" && ` by ${v.author_id === me ? "you" : names[v.author_id]}`}, <Ago at={v.created_at} /></p></div>
                {v.version !== current.version && (
                  <Button size="sm" variant="outline" disabled={busy || disabled} title={disabled ? "Save or discard your changes first" : undefined}
                    onClick={() => run(() => restoreSection(proposal.id, v.section, current.version, v.version), { success: `Version ${v.version} restored`, then: () => setOpen(false) })}>
                    {busy && <Spinner />}Restore
                  </Button>
                )}
              </div>
              {v.instruction && <p className="text-muted-foreground mt-2 text-xs">Asked for: “{v.instruction}”</p>}
              <div className="mt-3 max-h-48 overflow-auto break-words"><TextBlocks text={v.content} /></div>
            </li>
          ))}
        </ol>
      </SheetContent>
    </Sheet>
  )
}
