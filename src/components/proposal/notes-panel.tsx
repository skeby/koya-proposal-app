"use client"

import { CircleCheckIcon, FileTextIcon, OctagonXIcon, TriangleAlertIcon, UploadIcon, XIcon } from "lucide-react"
import { useRef, useState } from "react"
import { readNotesFile } from "@/app/actions"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { MAX_FILE_BYTES, MAX_NOTES_CHARS } from "@/lib/limits"
import type { Source } from "@/lib/notes/fill"
import { cleanTranscript, isTranscript } from "@/lib/notes/transcript"
import { FIELD_LABEL, type FieldKey } from "@/lib/proposal/fields"
import { cn } from "@/lib/utils"

export type Notes = { text: string; files: Source[]; keepWith: boolean }
export const NO_NOTES: Notes = { text: "", files: [], keepWith: true }
export const FILE_TYPES = ".pdf,.docx,.txt,.md,.vtt,.srt,text/plain,application/pdf"
const count = (n: number) => n.toLocaleString("en")

/** A made-up call, written the way people write notes. It leaves out the email address on purpose. */
const EXAMPLE = `Call with Ifeoma Okafor, Adire House, this morning

they sell fabric online, 2 shops, Lagos + Abeokuta
orders come in on Instagram, WhatsApp and the website and one person types them all into a sheet. takes her about 4 hrs a day, they miss a few every week

wants all orders in one place, auto reply with order number, daily list for each shop
not the website itself, they have someone for that
training for 3 staff

5 weeks, starting mid January
₦2,400,000, half upfront and half when it goes live`

export type Summary = { filled: number; look: FieldKey[]; kept: FieldKey[]; instructions: boolean; about: boolean }

export function FillSummary({ summary, onGo }: { summary: Summary; onGo: (key: FieldKey) => void }) {
  const names = (keys: FieldKey[], link: boolean) => keys.map((k, i) => (
    <span key={k}>{i > 0 && ", "}{link ? <button type="button" className="text-foreground underline underline-offset-4" onClick={() => onGo(k)}>{FIELD_LABEL[k]}</button> : FIELD_LABEL[k]}</span>
  ))
  if (!summary.about) return <Line bad>This does not look like notes about a client project, so nothing was filled in.</Line>
  return (
    <div className="grid gap-1.5 text-sm">
      <Line>{summary.filled === 1 ? "1 field" : `${summary.filled} fields`} filled from your notes. Read them before you save.</Line>
      {summary.look.length > 0 && <Line bad>Needs you: {names(summary.look, true)}</Line>}
      {summary.kept.length > 0 && <p className="text-muted-foreground pl-6">Left as you typed: {names(summary.kept, false)}</p>}
      {summary.instructions && <Line bad>The notes contain text that reads like commands to an AI. It was told to ignore them. Check where it came from.</Line>}
    </div>
  )
}
function Line({ bad = false, children }: { bad?: boolean; children: React.ReactNode }) {
  const Icon = bad ? TriangleAlertIcon : CircleCheckIcon
  return <p className="flex gap-2"><Icon className={cn("mt-0.5 size-4 shrink-0", bad ? "text-warning" : "text-success")} aria-hidden /><span className="min-w-0">{children}</span></p>
}

/** Everything the salesperson has from the call, in one box. Shown beside the form, or over it on small screens. */
export function NotesPanel({ notes, onNotes, filling, error, summary, onFill, onUndo, onGo, title }: {
  notes: Notes; onNotes: (change: (n: Notes) => Notes) => void
  filling: boolean; error: string | null; summary: Summary | null
  onFill: () => void; onUndo: () => void; onGo: (key: FieldKey) => void; title: React.ReactNode
}) {
  const picker = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState<string | null>(null)
  const [problems, setProblems] = useState<string[]>([])
  const [cleaned, setCleaned] = useState(false)
  const total = notes.text.length + notes.files.reduce((n, f) => n + f.text.length, 0)
  const room = 5 - notes.files.length - (notes.text.trim() ? 1 : 0)
  const empty = !notes.text.trim() && !notes.files.length

  /** One request per file, so one bad file does not stop the others. */
  async function add(files: File[]) {
    if (picker.current) picker.current.value = ""
    setProblems([])
    const failed: string[] = []
    for (const [i, file] of files.entries()) {
      if (i >= room) { failed.push(`"${file.name}" was not added. Up to 5 pieces fit: your notes and 4 files.`); continue }
      if (file.size > MAX_FILE_BYTES) { failed.push(`"${file.name}" is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is 4 MB. Paste the part that matters instead.`); continue }
      setReading(file.name)
      const form = new FormData()
      form.set("file", file)
      const result = await readNotesFile(form).catch(() => ({ ok: false as const, message: `"${file.name}" could not be uploaded. Check your connection and try again.` }))
      if (result.ok) onNotes((n) => ({ ...n, files: [...n.files, result.data] }))
      else failed.push(result.message)
    }
    setReading(null)
    setProblems(failed)
  }

  function type(value: string) {
    const transcript = isTranscript(value)
    setCleaned(transcript)
    onNotes((n) => ({ ...n, text: transcript ? cleanTranscript(value) : value }))
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (!filling && !reading) add([...e.dataTransfer.files]) }}>
      <div className="px-5 pt-5 pb-4">{title}</div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 pb-4">
        <div role="status" className="empty:hidden">{summary && <FillSummary summary={summary} onGo={onGo} />}</div>
        {error && <Alert variant="destructive"><OctagonXIcon /><AlertDescription>{error}</AlertDescription></Alert>}
        <Label htmlFor="notes" className="sr-only">Notes from the call</Label>
        <Textarea id="notes" value={notes.text} disabled={filling} onChange={(e) => type(e.target.value)} placeholder="Paste your notes, an email or a call transcript" className="min-h-48 flex-1 resize-none leading-relaxed" />
        {cleaned && <p className="text-muted-foreground -mt-2 text-xs">The time codes were removed from this transcript.</p>}
        {(notes.files.length > 0 || reading) && (
          <ul className="grid gap-2">
            {notes.files.map((f, i) => (
              <li key={i} className="flex items-center gap-2.5 rounded-lg border py-1 pr-1 pl-3 text-sm">
                <FileTextIcon className="text-muted-foreground size-4 shrink-0" aria-hidden />
                <span className="min-w-0 flex-1 truncate" title={f.name}>{f.name}</span>
                <span className="text-muted-foreground shrink-0 text-xs">{count(f.text.length)} characters</span>
                <Button type="button" variant="ghost" size="icon-sm" disabled={filling} aria-label={`Remove ${f.name}`} onClick={() => onNotes((n) => ({ ...n, files: n.files.filter((_, j) => j !== i) }))}><XIcon /></Button>
              </li>
            ))}
            {reading && <li className="text-muted-foreground flex items-center gap-2.5 rounded-lg border px-3 py-2 text-sm" role="status"><Spinner /><span className="truncate">Reading {reading}</span></li>}
          </ul>
        )}
        {problems.length > 0 && <Alert variant="destructive"><AlertDescription>{problems.map((p) => <p key={p}>{p}</p>)}</AlertDescription></Alert>}
        <div className="grid justify-items-start gap-2">
          <input ref={picker} type="file" multiple className="sr-only" tabIndex={-1} aria-label="Choose files" accept={FILE_TYPES} onChange={(e) => add([...(e.target.files ?? [])])} />
          <Button type="button" variant="outline" size="sm" disabled={filling || Boolean(reading) || room <= 0} onClick={() => picker.current?.click()}><UploadIcon />Add a file</Button>
          <p className="text-muted-foreground text-xs">PDF, Word, text or a call transcript (.vtt, .srt), up to 4 MB each. For a recording, paste the transcript from Zoom, Meet, Teams or Granola.</p>
        </div>
      </div>
      <div className="grid gap-3 border-t px-5 py-4">
        {total > MAX_NOTES_CHARS / 2 && <p className={cn("text-xs tabular-nums", total > MAX_NOTES_CHARS ? "text-destructive" : "text-muted-foreground")}>{count(total)} of {count(MAX_NOTES_CHARS)} characters{total > MAX_NOTES_CHARS && ". Remove a file or shorten the notes."}</p>}
        <div className="flex items-start gap-2">
          <Checkbox id="keep-notes" className="mt-0.5" checked={notes.keepWith} onCheckedChange={(v) => onNotes((n) => ({ ...n, keepWith: v === true }))} />
          <Label htmlFor="keep-notes" className="text-muted-foreground leading-snug font-normal">Save these with the proposal, so the draft can use them</Label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant={summary ? "outline" : "default"} disabled={filling || Boolean(reading) || empty || total > MAX_NOTES_CHARS} onClick={onFill}>{filling && <Spinner />}{filling ? "Reading your notes…" : summary ? "Fill again" : "Fill in the form"}</Button>
          {summary && !filling && <Button type="button" variant="ghost" onClick={onUndo}>Undo</Button>}
          {empty && !reading && <Button type="button" variant="ghost" onClick={() => type(EXAMPLE)}>Use example notes</Button>}
        </div>
      </div>
    </div>
  )
}
