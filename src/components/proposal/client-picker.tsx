"use client"

import { ContactRoundIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { askClients, type ClientPage } from "@/lib/clients"
import { MOST_TEXT, PAGE_SIZE, SEARCH_WAIT } from "@/lib/pages"
import type { Client } from "@/lib/types"

/** What is listed, and the text it is the answer to. */
type Shown = ClientPage & { text: string }
const MORE = "more"

/**
 * A search list of saved clients. The database searches, and gives back 20 at a time. `first` is the start of the whole list,
 * so the box opens at once. Choosing a client hands it back; it does not save anything.
 */
export function ClientPicker({ first, onPick }: { first: ClientPage; onPick: (client: Client) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><Button type="button" size="sm" variant="outline"><ContactRoundIcon />Saved clients</Button></PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] p-0" aria-label="Saved clients">
        <Picking first={first} onPick={(c) => { onPick(c); setOpen(false) }} />
      </PopoverContent>
    </Popover>
  )
}

function Picking({ first, onPick }: { first: ClientPage; onPick: (client: Client) => void }) {
  const [typed, setTyped] = useState(""), text = typed.trim()
  const [shown, setShown] = useState<Shown>({ ...first, text: "" })
  const [marked, setMarked] = useState(first.rows[0]?.id ?? "")
  const [failed, setFailed] = useState(false), [adding, setAdding] = useState(false)
  // The list still answers an older text. Nothing in it can be chosen then, or Enter would take the wrong client.
  const old = shown.text !== text
  const latest = useRef(text)
  latest.current = text

  useEffect(() => {
    setFailed(false)
    if (!text) { setShown({ ...first, text: "" }); setMarked(first.rows[0]?.id ?? ""); return }
    const stop = new AbortController()
    const timer = setTimeout(async () => {
      const page = await askClients(text, 0, stop.signal)
      if (stop.signal.aborted) return
      if (!page) return setFailed(true)
      setShown({ ...page, text })
      setMarked(page.rows[0]?.id ?? "")
    }, SEARCH_WAIT)
    return () => { clearTimeout(timer); stop.abort() }
  }, [text, first])

  async function more() {
    if (adding) return
    setAdding(true)
    const page = await askClients(text, shown.rows.length)
    setAdding(false)
    if (latest.current !== text) return
    if (!page) return setFailed(true)
    // Someone may have saved or removed a client in between, so a row can come twice.
    const have = new Set(shown.rows.map((c) => c.id)), rows = page.rows.filter((c) => !have.has(c.id))
    setFailed(false)
    setShown({ text, total: page.total, rows: [...shown.rows, ...rows] })
    if (rows[0]) setMarked(rows[0].id)
  }

  const left = shown.total - shown.rows.length
  return (
    <Command shouldFilter={false} value={marked} onValueChange={setMarked}>
      <CommandInput value={typed} onValueChange={setTyped} maxLength={MOST_TEXT} placeholder="Search by company, name or email" />
      <CommandList aria-busy={old || adding}>
        {shown.rows.map((c) => (
          <CommandItem key={c.id} value={c.id} disabled={old} onSelect={() => onPick(c)}>
            <span className="grid min-w-0"><span className="truncate font-medium">{c.company_name}</span><span className="text-muted-foreground truncate text-xs">{c.client_name}, {c.email}</span></span>
          </CommandItem>
        ))}
        {!old && left > 0 && <CommandItem value={MORE} disabled={adding} onSelect={more} className="text-muted-foreground justify-center text-xs">{adding ? "Loading" : `Show ${Math.min(left, PAGE_SIZE)} more`}</CommandItem>}
      </CommandList>
      <p role="status" className="text-muted-foreground border-t px-3 py-2 text-xs">
        {failed ? "The search did not work. Check your connection and that you are signed in, then type again." : old ? "Searching" : !shown.total ? (text ? "No saved client matches." : "No clients yet.") : left > 0 ? `${shown.rows.length} of ${shown.total}. Type to narrow it down.` : `${shown.total} ${shown.total === 1 ? "client" : "clients"}`}
      </p>
    </Command>
  )
}
