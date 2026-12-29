"use client"

import { ClipboardPasteIcon, FileTextIcon, Trash2Icon, UploadIcon } from "lucide-react"
import { useRef, useState } from "react"
import { pasteMaterial, removeMaterial, uploadMaterial } from "@/app/actions"
import { Confirm } from "@/components/confirm"
import { FILE_TYPES } from "@/components/proposal/notes-panel"
import { useAction } from "@/components/use-action"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { MAX_FILE_BYTES, MAX_NOTES_CHARS } from "@/lib/limits"
import type { Material } from "@/lib/types"

export function Materials({ id, items, readOnly }: { id: string; items: Material[]; readOnly: boolean }) {
  const { busy, error, run, clear } = useAction()
  const [problem, setProblem] = useState<string | null>(null)
  const [pasting, setPasting] = useState(false)
  const [name, setName] = useState("")
  const [text, setText] = useState("")
  const picker = useRef<HTMLInputElement>(null)

  function upload(file: File | undefined) {
    clear()
    setProblem(null)
    if (picker.current) picker.current.value = ""
    if (!file) return
    if (file.size > MAX_FILE_BYTES) return setProblem(`"${file.name}" is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is 4 MB. Paste the part that matters instead.`)
    const form = new FormData()
    form.set("file", file)
    run(() => uploadMaterial(id, form), { success: `Added ${file.name}`, quiet: true })
  }

  return (
    <section aria-labelledby="material-title" className="grid content-start gap-4">
      <div>
        <h2 id="material-title" className="font-semibold">Supporting material</h2>
        <p className="text-muted-foreground text-sm">Call notes, a brief or an email from the client. Claude reads the text and uses what is relevant.</p>
      </div>
      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          <input ref={picker} type="file" className="sr-only" tabIndex={-1} aria-label="Choose a file" accept={FILE_TYPES}
            onChange={(e) => upload(e.target.files?.[0])} />
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => picker.current?.click()}>{busy ? <Spinner /> : <UploadIcon />}Upload a file</Button>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setPasting((v) => !v)} aria-expanded={pasting}><ClipboardPasteIcon />Paste text</Button>
          <p className="text-muted-foreground basis-full text-xs">PDF, Word, text or a call transcript (.vtt, .srt), up to 4 MB each.</p>
        </div>
      )}
      {(problem ?? error) && <Alert variant="destructive"><AlertDescription>{problem ?? error}</AlertDescription></Alert>}
      {pasting && !readOnly && (
        <form className="grid gap-3 rounded-lg border p-4" onSubmit={(e) => {
          e.preventDefault()
          setProblem(null)
          run(() => pasteMaterial(id, name, text), { success: "Notes added", quiet: true, then: () => { setPasting(false); setName(""); setText("") } })
        }}>
          <div className="grid gap-2"><Label htmlFor="paste-name">Name</Label><Input id="paste-name" value={name} maxLength={120} placeholder="Call notes" onChange={(e) => setName(e.target.value)} /></div>
          <div className="grid gap-2"><Label htmlFor="paste-text">Text</Label><Textarea id="paste-text" rows={8} className="max-h-80" value={text} onChange={(e) => setText(e.target.value)} /></div>
          <div className="flex items-center gap-2">
            <Button type="submit" size="sm" disabled={busy || !text.trim()}>{busy && <Spinner />}Add notes</Button>
            <span className="text-muted-foreground text-xs tabular-nums">{text.length.toLocaleString("en")} of {MAX_NOTES_CHARS.toLocaleString("en")} characters</span>
          </div>
        </form>
      )}
      {items.length === 0 ? (
        <p className="text-muted-foreground rounded-lg border border-dashed p-4 text-sm">{readOnly ? "None was added." : "Nothing added. This is optional."}</p>
      ) : (
        <ul className="grid gap-2">
          {items.map((m) => (
            <li key={m.id} className="rounded-lg border">
              <Collapsible>
                <div className="flex items-center gap-2 p-3">
                  <FileTextIcon className="text-muted-foreground size-4 shrink-0" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium" title={m.name}>{m.name}</p>
                    <p className="text-muted-foreground text-xs">{m.content.length.toLocaleString("en")} characters read</p>
                  </div>
                  <CollapsibleTrigger asChild><Button type="button" variant="ghost" size="sm">View text</Button></CollapsibleTrigger>
                  {!readOnly && (
                    <Confirm title="Remove this material?" action="Remove" busy={busy}
                      description={`"${m.name}" will no longer be used. Sections already written stay as they are until you regenerate them.`}
                      trigger={<Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Remove ${m.name}`}><Trash2Icon /></Button>}
                      onConfirm={(close) => run(() => removeMaterial(id, m.id), { success: "Removed", then: close })} />
                  )}
                </div>
                <CollapsibleContent><pre className="text-muted-foreground max-h-72 overflow-auto border-t p-3 font-sans text-xs break-words whitespace-pre-wrap">{m.content}</pre></CollapsibleContent>
              </Collapsible>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
