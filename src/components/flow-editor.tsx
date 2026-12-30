"use client"

import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type Announcements, type DragEndEvent, type UniqueIdentifier } from "@dnd-kit/core"
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable"
import { ArrowDownIcon, ArrowUpIcon, GripVerticalIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { useEffect, useState } from "react"
import { saveApprovalFlow } from "@/app/actions"
import { AmountInput, ONLY_NUMBERS } from "@/components/amount-input"
import { Confirm } from "@/components/confirm"
import { getKept, keep } from "@/components/unsaved"
import { useAction } from "@/components/use-action"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { draftOf, MAX_NAME, MAX_STAGES, naira, stageProblems, stagesAt, stagesOf, type DraftStage, type Stage, type StageField } from "@/lib/approval"
import { amountOf } from "@/lib/proposal/price"
import { inWords } from "@/lib/proposal/review"
import { cn } from "@/lib/utils"

type Person = { id: string; name: string }
const KEPT = "approval-flow"
const labelOf = (s: DraftStage, n: number) => s.name.trim() || `stage ${n}`

/** Changes that are not saved yet, and the version of the flow they were made on. */
type Kept = { version: number; stages: DraftStage[] }

/** `enough`: whether the people who can approve now are enough for the saved stages. */
export function FlowEditor({ flow, people, enough }: { flow: { version: number; stages: Stage[] }; people: Person[]; enough: boolean }) {
  const saved = draftOf(flow.stages, people.map((p) => p.id))
  const [{ version, stages }, setDraft] = useState<Kept>(() => getKept<Kept>(KEPT) ?? { version: flow.version, stages: saved })
  const [tried, setTried] = useState(false)
  const { busy, error, run, clear } = useAction()
  const text = JSON.stringify(stagesOf(stages)), dirty = text !== JSON.stringify(stagesOf(saved)) || stages.some((s, i) => i > 0 && s.limited && !s.from)
  // Someone else saved other stages after these changes were started. Saving would undo theirs without anyone noticing.
  const overtaken = dirty && version !== flow.version
  useEffect(() => keep(KEPT, dirty ? { version, stages } : undefined), [dirty, version, stages])

  const problems = stageProblems(stages), wrong = problems.findIndex((p) => Object.keys(p).length > 0)
  const change = (next: DraftStage[]) => { clear(); setDraft({ version: dirty ? version : flow.version, stages: next }) }
  const edit = (i: number, some: Partial<DraftStage>) => change(stages.map((s, n) => (n === i ? { ...s, ...some } : s)))
  const move = (from: number, to: number) => change(arrayMove(stages, from, to))
  // Dragging starts at the handle, after a few pixels, so a click or a tap on it moves nothing. The handle works with the keyboard too.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }))
  const placeOf = (id: UniqueIdentifier) => stages.findIndex((s) => s.id === id)
  function drop({ active, over }: DragEndEvent) {
    if (over && over.id !== active.id) move(placeOf(active.id), placeOf(over.id))
  }
  // What a screen reader says while a stage is being moved.
  const said = (id: UniqueIdentifier) => labelOf(stages[placeOf(id)], placeOf(id) + 1), nth = (id: UniqueIdentifier) => `stage ${placeOf(id) + 1} of ${stages.length}`
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${said(active.id)}, ${nth(active.id)}.`,
    // Over its own place it says the same again, because this is called right after the start too.
    onDragOver: ({ active, over }) => (over?.id === active.id ? `Picked up ${said(active.id)}, ${nth(active.id)}.` : over ? `${said(active.id)} would be ${nth(over.id)}.` : undefined),
    onDragEnd: ({ active, over }) => `${said(active.id)} is now ${nth((over ?? active).id)}.`,
    onDragCancel: ({ active }) => `Not moved. ${said(active.id)} is still ${nth(active.id)}.`,
  }
  function add() {
    const id = crypto.randomUUID()
    change([...stages, { id, name: "", limited: true, from: "", people: null }])
    requestAnimationFrame(() => document.getElementById(`${id}-name`)?.focus())
  }
  function save(event: React.FormEvent) {
    event.preventDefault()
    if (overtaken) return
    if (wrong >= 0) {
      setTried(true)
      const box = document.getElementById(`${stages[wrong].id}-${Object.keys(problems[wrong])[0]}`)
      box?.scrollIntoView({ block: "center" })
      return box?.focus({ preventScroll: true })
    }
    // The saved flow gives this page a new key, so it starts from what was stored.
    run(() => saveApprovalFlow(stagesOf(stages), version), { success: "Approval flow saved", then: () => keep(KEPT, undefined) })
  }

  return (
    <form onSubmit={save} noValidate className="flex flex-1 flex-col">
      <div className="grid flex-1 content-start gap-x-8 gap-y-4 pb-8 @4xl:grid-cols-[17rem_minmax(0,1fr)] @4xl:gap-y-10">
        <div>
          <h2 className="font-semibold">Stages</h2>
          <p className="text-muted-foreground mt-0.5 text-sm text-pretty">A proposal goes through these in order before it can be sent. A change counts from now on. What is already waiting keeps the stages it was sent with.</p>
        </div>
        <div className="grid min-w-0 content-start gap-4">
          {!enough && !dirty && <Alert variant="destructive"><AlertDescription>Some proposals cannot be approved at the moment. Each stage needs a different person, and there are not enough people left. Choose more people, or take a stage out.</AlertDescription></Alert>}
          <DndContext id="stages" sensors={sensors} collisionDetection={closestCenter} modifiers={[({ transform }) => ({ ...transform, x: 0 })]} onDragEnd={drop}
            accessibility={{ announcements, screenReaderInstructions: { draggable: "Press space to pick this stage up. Move it with the up and down arrow keys, then press space to put it down, or escape to leave it where it was." } }}>
            <SortableContext items={stages.map((s) => s.id)} strategy={verticalListSortingStrategy} disabled={busy || stages.length < 2}>
              <ol className="grid gap-4">
                {stages.map((s, i) => (
                  <StageCard key={s.id} stage={s} n={i + 1} first={i === 0} last={i === stages.length - 1} people={people} problems={tried ? problems[i] : s.people?.length === 0 && saved[i]?.people?.length === 0 && s.id === saved[i].id ? { people: "Nobody who was chosen can still approve. Choose someone else." } : {}} disabled={busy}
                    onChange={(some) => edit(i, some)} onMove={(by) => move(i, i + by)} onRemove={() => change(stages.filter((_, n) => n !== i))} />
                ))}
              </ol>
            </SortableContext>
          </DndContext>
          <div><Button type="button" size="sm" variant="outline" disabled={busy || stages.length >= MAX_STAGES} onClick={add}><PlusIcon />Add a stage</Button>
            {stages.length >= MAX_STAGES && <span className="text-muted-foreground ml-3 text-sm">{MAX_STAGES} stages is the most.</span>}</div>
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        </div>

        <div className="mt-6 @4xl:mt-0"><h2 className="font-semibold">Try a price</h2><p className="text-muted-foreground mt-0.5 text-sm text-pretty">See which stages it goes through. For a range, the higher amount counts. A price in another currency goes through all of them.</p></div>
        <TryPrice stages={stages} />

        <div className="mt-6 @4xl:mt-0"><h2 className="font-semibold">Who gets it</h2></div>
        <ul className="text-muted-foreground max-w-2xl list-disc space-y-1.5 pl-4 text-sm">
          <li>The app asks one person in the stage: whoever has the fewest proposals waiting. Only they are told.</li>
          <li>After a day without an answer they get a reminder on the next working morning, and one more person is asked. Anyone else in the stage can step in.</li>
          <li>Each stage needs a different person, and nobody approves their own proposal. If a later stage cannot do without someone, they are kept for it.</li>
          <li>If changes are asked for, the proposal starts again at the first stage.</li>
        </ul>
      </div>
      {dirty && (
        <div className="bg-background/95 sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-2 border-t px-4 py-3 backdrop-blur lg:-mx-6 lg:px-6">
          {overtaken && <p role="alert" className="text-destructive w-full text-sm">Someone else changed the approval flow, so these changes cannot be saved. Discard them to see the stages as they are now.</p>}
          <Button type="submit" disabled={busy || overtaken}>{busy && <Spinner />}Save changes</Button>
          <Confirm busy={false} danger title="Discard your changes?" action="Discard" description="The stages go back to what was last saved. This cannot be undone."
            trigger={<Button type="button" variant="ghost" disabled={busy}>Discard</Button>} onConfirm={(close) => { clear(); setDraft({ version: flow.version, stages: saved }); setTried(false); close() }} />
        </div>
      )}
    </form>
  )
}

function StageCard({ stage: s, n, first, last, people, problems, disabled, onChange, onMove, onRemove }: {
  stage: DraftStage; n: number; first: boolean; last: boolean; people: Person[]; problems: Partial<Record<StageField, string>>; disabled: boolean
  onChange: (some: Partial<DraftStage>) => void; onMove: (by: 1 | -1) => void; onRemove: () => void
}) {
  const [refused, setRefused] = useState(false)
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging, isSorting, newIndex } = useSortable({ id: s.id })
  const label = labelOf(s, n), id = (field: string) => `${s.id}-${field}`
  const note = (field: StageField) => <p id={`${id(field)}-note`} role={problems[field] ? "alert" : undefined} className="text-destructive text-xs empty:hidden">{problems[field]}</p>
  const chosen = s.people
  return (
    // Only the place changes while it moves, never the size: the cards are not equally high.
    <li ref={setNodeRef} style={{ transform: transform ? `translate3d(0, ${Math.round(transform.y)}px, 0)` : undefined, transition }}
      className={cn("rounded-lg border motion-reduce:transition-none!", isDragging && "bg-background border-foreground/30 relative z-10 shadow-lg")}>
      <fieldset disabled={disabled} className="grid gap-5 p-4">
        <legend className="sr-only">Stage {n}</legend>
        <div className="flex items-start gap-3">
          {!(first && last) && <Button ref={setActivatorNodeRef} type="button" size="icon" variant="ghost" {...attributes} {...listeners} aria-label={`Move ${label}`}
            className={cn("text-muted-foreground mt-6.5 -mr-2 -ml-2 h-8 w-6 shrink-0 cursor-grab touch-none", isDragging && "cursor-grabbing")}><GripVerticalIcon /></Button>}
          <span aria-hidden className="bg-muted mt-7 flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-medium tabular-nums">{isSorting ? newIndex + 1 : n}</span>
          <div className="grid min-w-0 flex-1 gap-2"><Label htmlFor={id("name")}>Name</Label>
            <Input id={id("name")} value={s.name} maxLength={MAX_NAME} autoComplete="off" placeholder="Management" aria-invalid={Boolean(problems.name) || undefined} aria-describedby={`${id("name")}-note`} onChange={(e) => onChange({ name: e.target.value })} />
            {note("name")}</div>
          <div className="mt-6.5 flex shrink-0">
            <Button type="button" size="icon" variant="ghost" className="size-8" aria-label={`Move ${label} up`} disabled={first} onClick={() => onMove(-1)}><ArrowUpIcon /></Button>
            <Button type="button" size="icon" variant="ghost" className="size-8" aria-label={`Move ${label} down`} disabled={last} onClick={() => onMove(1)}><ArrowDownIcon /></Button>
            <Button type="button" size="icon" variant="ghost" className="size-8" aria-label={`Remove ${label}`} disabled={first && last} onClick={onRemove}><Trash2Icon /></Button>
          </div>
        </div>
        <div className={cn("grid gap-5 @2xl:grid-cols-2", first && last ? "sm:pl-10" : "sm:pl-15")}>
          <div className="grid content-start gap-2">
            <Label htmlFor={id("applies")}>Applies to</Label>
            {first ? <p id={id("applies")} className="flex h-9 items-center text-sm">Every proposal</p> : (
              <div className="flex gap-2">
                <Select value={s.limited ? "from" : "all"} onValueChange={(v) => onChange({ limited: v === "from" })}>
                  <SelectTrigger id={id("applies")} className={cn(s.limited && "w-auto shrink-0")}>{s.limited ? "Prices from" : "Every proposal"}</SelectTrigger>
                  <SelectContent><SelectItem value="all">Every proposal</SelectItem><SelectItem value="from">Prices from an amount</SelectItem></SelectContent>
                </Select>
                {s.limited && (
                  <div className="relative min-w-0 flex-1"><span aria-hidden className="text-muted-foreground pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm">₦</span>
                    <AmountInput id={id("from")} aria-label={`Lowest price for ${label}, in naira`} value={s.from} className="pl-7" aria-invalid={Boolean(problems.from) || undefined} aria-describedby={`${id("from")}-note`}
                      onAmount={(from) => { setRefused(false); onChange({ from }) }} onOther={() => setRefused(true)} onBlur={() => setRefused(false)} /></div>
                )}
              </div>
            )}
            {refused ? <p role="alert" className="text-destructive text-xs">{ONLY_NUMBERS}</p> : note("from")}
          </div>
          <div className="grid content-start gap-2">
            <Label htmlFor={id("who")}>Who approves</Label>
            <Select value={s.people ? "some" : "anyone"} onValueChange={(v) => onChange({ people: v === "some" ? s.people ?? [] : null })}>
              <SelectTrigger id={id("who")}>{s.people ? "People you choose" : "Anyone who can approve"}</SelectTrigger>
              <SelectContent><SelectItem value="anyone">Anyone who can approve</SelectItem><SelectItem value="some">People you choose</SelectItem></SelectContent>
            </Select>
            {!chosen ? <p className="text-muted-foreground text-xs">{people.length ? inWords(people.map((p) => p.name)) : "Nobody has a role that can approve."}</p> : (
              <div id={id("people")} tabIndex={-1} role="group" aria-label={`Who approves ${label}`} className="grid gap-2 rounded-md border p-3 outline-none">
                {people.map((p) => (
                  <div key={p.id} className="flex items-center gap-2">
                    <Checkbox id={id(p.id)} checked={chosen.includes(p.id)} onCheckedChange={(on) => onChange({ people: on === true ? [...chosen, p.id] : chosen.filter((o) => o !== p.id) })} />
                    <Label htmlFor={id(p.id)} className="font-normal">{p.name}</Label>
                  </div>
                ))}
              </div>
            )}
            {note("people")}
          </div>
        </div>
      </fieldset>
    </li>
  )
}

function TryPrice({ stages }: { stages: DraftStage[] }) {
  const [price, setPrice] = useState(""), [refused, setRefused] = useState(false)
  const amount = amountOf(price), named = stages.map((s, i) => ({ name: s.name.trim() || `Stage ${i + 1}`, from: s.limited && i > 0 ? amountOf(s.from) ?? Infinity : null }))
  const through = amount === null ? [] : stagesAt(named, amount), open = named.filter((s) => s.from === Infinity)
  return (
    <div className="grid max-w-md content-start gap-2">
      <Label htmlFor="try-price">Price in naira</Label>
      <AmountInput id="try-price" value={price} onAmount={(a) => { setRefused(false); setPrice(a) }} onOther={() => setRefused(true)} onBlur={() => setRefused(false)} />
      <p role="status" className="text-sm">{refused ? <span className="text-destructive text-xs">{ONLY_NUMBERS}</span>
        : amount === null ? <span className="text-muted-foreground">Type a price.</span>
        : <>{naira(amount)} goes through <span className="font-medium">{inWords(through.map((s, i) => `${i + 1}. ${s.name}`))}</span>.{open.length > 0 && ` ${inWords(open.map((s) => s.name))} ${open.length > 1 ? "have" : "has"} no amount yet.`}</>}</p>
    </div>
  )
}
