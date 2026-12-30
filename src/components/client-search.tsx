"use client"

import { SearchIcon, XIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState, useTransition } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { clientsPath, MOST_TEXT } from "@/lib/clients"

/** The search box above the clients. The text goes in the address, so Back, a reload and the page links keep it. */
export function ClientSearch({ text }: { text: string }) {
  const [typed, setTyped] = useState(text)
  const [busy, start] = useTransition()
  const router = useRouter(), box = useRef<HTMLInputElement>(null), asked = useRef(text)
  const ask = (next: string) => {
    if (next === asked.current) return
    asked.current = next
    start(() => router.replace(clientsPath(next), { scroll: false }))
  }
  // Back, or a link to all clients, changes the address without this box.
  useEffect(() => { if (text !== asked.current) { asked.current = text; setTyped(text) } }, [text])
  useEffect(() => {
    const timer = setTimeout(() => ask(typed.trim()), 250)
    return () => clearTimeout(timer)
  }, [typed])
  return (
    <form role="search" className="relative w-full max-w-sm" onSubmit={(e) => { e.preventDefault(); ask(typed.trim()) }}>
      <SearchIcon aria-hidden className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
      <Input ref={box} value={typed} maxLength={MOST_TEXT} autoComplete="off" enterKeyHint="search" aria-label="Search the clients" placeholder="Search by company, name or email" className="px-9" onChange={(e) => setTyped(e.target.value)} />
      {busy ? <Spinner className="absolute top-1/2 right-3 -translate-y-1/2" />
        : typed && <Button type="button" variant="ghost" size="icon" aria-label="Clear the search" className="absolute top-1/2 right-1 size-7 -translate-y-1/2" onClick={() => { setTyped(""); ask(""); box.current?.focus() }}><XIcon /></Button>}
    </form>
  )
}
