"use client"

import { SearchIcon, XIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useEffect, useEffectEvent, useRef, useState, useTransition } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { MOST_TEXT, pathWith, SEARCH_WAIT } from "@/lib/pages"

/**
 * The search box above a list. The text goes in the address, so Back, a reload and the page links keep it. `keep` is what else
 * belongs in the address, such as the filter. The list itself is searched in the database.
 */
export function SearchBox({ text, path, keep = {}, label, placeholder, className = "" }: { text: string; path: string; keep?: Record<string, string>; label: string; placeholder: string; className?: string }) {
  const [typed, setTyped] = useState(text)
  const [busy, start] = useTransition()
  const router = useRouter(), box = useRef<HTMLInputElement>(null), asked = useRef(text)
  // An effect event, so that it goes to the filter that is chosen now and not to the one from when the typing began.
  const ask = useEffectEvent((next: string) => go(next))
  function go(next: string) {
    if (next === asked.current) return
    asked.current = next
    start(() => router.replace(pathWith(path, { ...keep, q: next }), { scroll: false }))
  }
  // Back, or a link to the whole list, changes the address without this box.
  useEffect(() => { if (text !== asked.current) { asked.current = text; setTyped(text) } }, [text])
  useEffect(() => {
    const timer = setTimeout(() => ask(typed.trim()), SEARCH_WAIT)
    return () => clearTimeout(timer)
  }, [typed])
  return (
    <form role="search" className={`relative w-full max-w-sm ${className}`} onSubmit={(e) => { e.preventDefault(); go(typed.trim()) }}>
      <SearchIcon aria-hidden className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
      <Input ref={box} value={typed} maxLength={MOST_TEXT} autoComplete="off" enterKeyHint="search" aria-label={label} placeholder={placeholder} className="px-9" onChange={(e) => setTyped(e.target.value)} />
      {busy ? <Spinner className="absolute top-1/2 right-3 -translate-y-1/2" />
        : typed && <Button type="button" variant="ghost" size="icon" aria-label="Clear the search" className="absolute top-1/2 right-1 size-7 -translate-y-1/2" onClick={() => { setTyped(""); go(""); box.current?.focus() }}><XIcon /></Button>}
    </form>
  )
}
