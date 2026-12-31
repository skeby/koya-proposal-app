"use client"

import { CheckIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import type { Page } from "@/lib/ask"
import { MOST_TEXT, PAGE_SIZE, SEARCH_WAIT } from "@/lib/pages"

const MORE = "more"
const FAILED = "The search did not work. Check your connection and that you are signed in, then type again."

/**
 * A list to search and choose from. The database searches, and gives back 20 at a time. `first` is the start of the whole list, so it
 * opens at once. `ask` has to be the same function each time. With `picked`, more than one can be chosen: those have a tick, and
 * choosing one again takes it out. `words`: one, more than one, nothing found, and nothing there at all.
 */
export function SearchList<T extends { id: string }>({ first, ask, placeholder, words: [one, many, nothing, none], row, onPick, picked }: {
  first: Page<T>; ask: (text: string, skip: number, signal?: AbortSignal) => Promise<Page<T> | null>
  placeholder: string; words: [string, string, string, string]; row: (item: T) => React.ReactNode; onPick: (item: T) => void; picked?: (id: string) => boolean
}) {
  const [typed, setTyped] = useState(""), text = typed.trim()
  /** What is listed, and the text it is the answer to. */
  const [shown, setShown] = useState<Page<T> & { text: string }>({ ...first, text: "" })
  const [marked, setMarked] = useState(first.rows[0]?.id ?? "")
  const [failed, setFailed] = useState(false), [adding, setAdding] = useState(false)
  // The list still answers an older text. Nothing in it can be chosen then, or Enter would take the wrong one.
  const old = shown.text !== text
  const latest = useRef(text)
  latest.current = text

  useEffect(() => {
    setFailed(false)
    if (!text) { setShown({ ...first, text: "" }); setMarked(first.rows[0]?.id ?? ""); return }
    const stop = new AbortController()
    const timer = setTimeout(async () => {
      const page = await ask(text, 0, stop.signal)
      if (stop.signal.aborted) return
      if (!page) return setFailed(true)
      setShown({ ...page, text })
      setMarked(page.rows[0]?.id ?? "")
    }, SEARCH_WAIT)
    return () => { clearTimeout(timer); stop.abort() }
  }, [text, first, ask])

  async function more() {
    if (adding) return
    setAdding(true)
    const page = await ask(text, shown.rows.length)
    setAdding(false)
    if (latest.current !== text) return
    if (!page) return setFailed(true)
    // Someone may have added or removed one in between, so a row can come twice.
    const have = new Set(shown.rows.map((c) => c.id)), rows = page.rows.filter((c) => !have.has(c.id))
    setFailed(false)
    setShown({ text, total: page.total, rows: [...shown.rows, ...rows] })
    if (rows[0]) setMarked(rows[0].id)
  }

  const left = shown.total - shown.rows.length
  return (
    <Command shouldFilter={false} value={marked} onValueChange={setMarked}>
      <CommandInput value={typed} onValueChange={setTyped} maxLength={MOST_TEXT} placeholder={placeholder} />
      <CommandList aria-busy={old || adding} aria-multiselectable={picked ? true : undefined}>
        {shown.rows.map((item) => (
          <CommandItem key={item.id} value={item.id} disabled={old} onSelect={() => onPick(item)}>
            {row(item)}{picked?.(item.id) && <CheckIcon role="img" aria-label="Chosen" className="ml-auto size-4 shrink-0" />}
          </CommandItem>
        ))}
        {!old && left > 0 && <CommandItem value={MORE} disabled={adding} onSelect={more} className="text-muted-foreground justify-center text-xs">{adding ? "Loading" : `Show ${Math.min(left, PAGE_SIZE)} more`}</CommandItem>}
      </CommandList>
      <p role="status" className="text-muted-foreground border-t px-3 py-2 text-xs">
        {failed ? FAILED : old ? "Searching" : !shown.total ? (text ? nothing : none) : left > 0 ? `${shown.rows.length} of ${shown.total}. Type to narrow it down.` : `${shown.total} ${shown.total === 1 ? one : many}`}
      </p>
    </Command>
  )
}

/** Two lines of one row: what it is called, and what tells it apart from another with the same name. */
export const TwoLines = ({ name, below }: { name: string; below: string | null }) => (
  <span className="grid min-w-0"><span className="truncate font-medium">{name}</span>{below && <span className="text-muted-foreground truncate text-xs">{below}</span>}</span>
)
