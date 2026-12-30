"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { createContext, use, useEffect, useOptimistic, useState, useTransition } from "react"

const Going = createContext<{ to: string | null; go: ((href: string) => void) | null }>({ to: null, go: null })

/**
 * Tabs, filters and page links that answer at once: the new one is marked and a skeleton takes the place of the content
 * until the server has answered. React puts the old tab back by itself if the page does not come.
 */
export function Switch({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const [, start] = useTransition()
  const [to, setTo] = useOptimistic<string | null>(null)
  return <Going value={{ to, go: (href) => start(() => { setTo(href); router.push(href) }) }}>{children}</Going>
}

/** A link inside a Switch. `on`: this is the page the server sent. Outside a Switch it is a normal link. */
export function SwitchLink({ href, on, classOn = "", classOff = "", className = "", current = "page", ...props }: Omit<React.ComponentProps<typeof Link>, "href" | "onNavigate"> & {
  href: string; on: boolean; classOn?: string; classOff?: string; current?: "page" | "true"
}) {
  const { to, go } = use(Going)
  const active = to ? to === href : on
  return (
    <Link href={href} aria-current={active ? current : undefined} className={`${className} ${active ? classOn : classOff}`}
      // Opening it in a new tab does not come through here, so that still works.
      onNavigate={(event) => { if (go) { event.preventDefault(); if (!active) go(href) } }} {...props} />
  )
}

/** What the switch changes. A page that is remembered comes back within 100 ms, so the skeleton waits that long instead of flashing. */
export function SwitchBody({ fallback, children }: { fallback: React.ReactNode; children: React.ReactNode }) {
  const { to } = use(Going)
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!to) return
    const timer = setTimeout(() => setSlow(true), 100)
    return () => { clearTimeout(timer); setSlow(false) }
  }, [to])
  const waiting = Boolean(to) && slow
  // The old content stays in the page while it is hidden, so nothing typed there is lost if the switch fails.
  return <><div className={waiting ? "hidden" : "contents"}>{children}</div>{waiting && fallback}</>
}

/** For a list whose rows are all here already: only the address changes, and nothing is fetched. */
export function SwitchHere({ children }: { children: React.ReactNode }) {
  return <Going value={{ to: null, go: (href) => window.history.pushState(null, "", href) }}>{children}</Going>
}
