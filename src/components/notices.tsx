"use client"

import { BellIcon, SettingsIcon } from "lucide-react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { createContext, use, useCallback, useEffect, useEffectEvent, useRef, useState } from "react"
import { toast } from "sonner"
import { readNotifications } from "@/app/actions"
import { browserNoticesOn, browserPermission, keepPush, notNow, offerBrowserNotices, pushOn, showNotice, turnOnBrowserNotices } from "@/components/browser-notices"
import { Ago } from "@/components/time"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import type { Notice } from "@/lib/notifications"
import { cn } from "@/lib/utils"

/** `latest` is the newest log entry this person can see. When it moves, something on the screen may be out of date. */
export type Pulse = { notices: Notice[]; latest: number }

const EVERY = 60_000
type Shared = { notices: Notice[]; read: (ids: number[]) => void; open: boolean; setOpen: (open: boolean) => void }
const Notices = createContext<Shared>({ notices: [], read: () => {}, open: false, setOpen: () => {} })

/**
 * Keeps an open page honest. It asks for one small answer: is there anything new for me? Once a minute while someone can see the page,
 * when they come back to it or go to another one, and at once when a push notification arrives. A hidden page does not ask. Only when something changed is
 * the page read again. `server` is what the page itself was made with, so a person's own change,
 * which already refreshed the page, does not refresh it twice.
 */
export function NoticesProvider({ server, me, pushKey, children }: { server: Pulse; me: string; pushKey: string | null; children: React.ReactNode }) {
  const router = useRouter(), path = usePathname()
  const [from, setFrom] = useState(server)
  const [pulse, setPulse] = useState(server)
  if (from !== server) { setFrom(server); setPulse(server) }
  // Kept here and not in the bell: while a page loads, the bell is another one than on the page itself, and the list would close when
  // the page comes. It holds the page it was opened on, so going to another page closes it.
  const [openOn, setOpenOn] = useState<string | null>(null)
  // Read here, but the server may not know yet.
  const [done, setDone] = useState<readonly number[]>([])
  const newest = useRef(Math.max(0, ...server.notices.map((n) => n.id)))
  const notices = pulse.notices.map((n) => (done.includes(n.id) ? { ...n, unread: false } : n))

  const read = useCallback((ids: number[]) => {
    if (!ids.length) return
    setDone((d) => [...d, ...ids])
    // If this fails, they are simply unread again on the next page.
    readNotifications(ids).catch(() => {})
  }, [])

  const tell = (n: Notice) => {
    if (document.visibilityState === "visible" && document.hasFocus()) {
      toast(n.title, { description: n.body, action: { label: "Open", onClick: () => router.push(n.href) } })
    } else if (browserNoticesOn() && !pushOn()) showNotice(n.title, n.body, `koya-${n.id}`, () => router.push(n.href))
  }

  const last = useRef(0)
  const look = useEffectEvent(async () => {
    // Nobody is looking. Only a browser that cannot get push notifications still needs this page to look for them.
    if (document.visibilityState === "hidden" && (pushOn() || !browserNoticesOn())) return
    let next: Pulse
    try {
      // Signed out: the answer is a redirect, and the next click says so.
      const answer = await fetch("/pulse", { redirect: "manual", cache: "no-store" })
      if (!answer.ok) return
      next = await answer.json()
    } catch { return }
    const fresh = next.notices.filter((n) => n.unread && n.id > newest.current)
    newest.current = Math.max(newest.current, ...next.notices.map((n) => n.id))
    fresh.slice(0, 3).reverse().forEach(tell)
    const moved = next.latest !== pulse.latest
    setPulse(next)
    if (moved) router.refresh()
  })
  useEffect(() => {
    last.current = Date.now()
    const now = () => { if (document.visibilityState === "visible" && Date.now() - last.current > 2_000) { last.current = Date.now(); void look() } }
    const timer = setInterval(() => { last.current = Date.now(); void look() }, EVERY)
    window.addEventListener("focus", now)
    document.addEventListener("visibilitychange", now)
    return () => { clearInterval(timer); window.removeEventListener("focus", now); document.removeEventListener("visibilitychange", now) }
  }, [])

  // A page that someone just left comes back from memory, so it may be older than what a colleague did since.
  const arrived = useRef(path)
  useEffect(() => {
    if (arrived.current === path) return
    arrived.current = path
    const timer = setTimeout(() => { last.current = Date.now(); void look() }, Math.max(0, last.current + 2_000 - Date.now()))
    return () => clearTimeout(timer)
  }, [path])
  useEffect(() => { void keepPush(pushKey) }, [pushKey, me])
  // What public/sw.js says to open pages: something is new, or a notification was clicked.
  const heard = useEffectEvent((event: MessageEvent) => {
    if (event.data?.koya === "look") void look()
    if (event.data?.koya === "open" && typeof event.data.href === "string") router.push(event.data.href)
  })
  useEffect(() => {
    const worker = navigator.serviceWorker as ServiceWorkerContainer | undefined
    worker?.addEventListener("message", heard)
    return () => worker?.removeEventListener("message", heard)
  }, [])

  // Staying on the proposal for a second is reading what the bell says about it. Any sooner would also change the page
  // while the browser is still putting it together, and React would then draw it twice.
  const opened = notices.filter((n) => n.unread && path.startsWith(n.href.split("/").slice(0, 3).join("/"))).map((n) => n.id).join()
  useEffect(() => {
    if (!opened) return
    const timer = setTimeout(() => read(opened.split(",").map(Number)), 1000)
    return () => clearTimeout(timer)
  }, [opened, read])

  return <Notices value={{ notices, read, open: openOn === path, setOpen: (open) => setOpenOn(open ? path : null) }}>{children}</Notices>
}

/**
 * Offers notifications from the browser. Opening the bell does not ask by itself: people who only want to read the list
 * would press "Block", and the browser never asks a second time.
 */
function Offer() {
  // The panel is only drawn after a click, so the browser can be asked straight away.
  const [shown, setShown] = useState(offerBrowserNotices)
  if (!shown) return null
  const accept = async () => {
    await turnOnBrowserNotices()
    setShown(false)
    if (browserPermission() === "denied") toast.info("Your browser blocks notifications now", { description: "You can allow them in its site settings, beside the address bar." })
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t py-2 pr-2 pl-4 text-sm">
      <p>Get push notifications?</p>
      <div className="flex max-sm:-ml-3"><Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => { notNow(); setShown(false) }}>Not now</Button><Button size="sm" variant="secondary" onClick={() => void accept()}>Turn on</Button></div>
    </div>
  )
}

export function Bell() {
  const { notices, read, open, setOpen } = use(Notices)
  const unread = notices.filter((n) => n.unread)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative size-8 max-sm:ml-auto" aria-label={unread.length ? `Notifications, ${unread.length} unread` : "Notifications"}>
          <BellIcon />
          {unread.length > 0 && <span aria-hidden className="bg-foreground text-background absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] leading-none font-medium tabular-nums">{unread.length}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(24rem,calc(100vw-2rem))] p-0">
        <div className="flex h-11 items-center justify-between gap-3 border-b px-4">
          <h2 className="text-sm font-medium">Notifications</h2>
          {unread.length > 0 && <Button size="sm" variant="ghost" className="-mr-2" onClick={() => read(unread.map((n) => n.id))}>Mark all as read</Button>}
        </div>
        {notices.length === 0 ? <p className="text-muted-foreground px-4 py-8 text-center text-sm">Nothing yet. Decisions about your proposals show up here.</p> : (
          <ul className="max-h-[min(24rem,60vh)] divide-y overflow-y-auto">
            {notices.map((n) => (
              <li key={n.id}>
                <Link href={n.href} onClick={() => { read(n.unread ? [n.id] : []); setOpen(false) }} className="hover:bg-muted/60 focus-visible:bg-muted/60 grid grid-cols-[0.5rem_minmax(0,1fr)] gap-x-2.5 px-4 py-3 text-sm outline-none">
                  <span className={cn("mt-1.5 size-2 rounded-full", n.unread && "bg-foreground")}>{n.unread && <span className="sr-only">Unread</span>}</span>
                  <span className="grid min-w-0 gap-0.5 [overflow-wrap:anywhere]">
                    <span className={n.unread ? "font-medium" : "text-muted-foreground"}>{n.title}</span>
                    <span className="text-muted-foreground line-clamp-3">{n.body}</span>
                    <span className="text-muted-foreground text-xs"><Ago at={n.at} /></span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <Offer />
        <Link href="/settings#notifications" onClick={() => setOpen(false)} className="text-muted-foreground hover:text-foreground flex h-11 items-center gap-2 border-t px-4 text-sm"><SettingsIcon className="size-4" />Notification settings</Link>
      </PopoverContent>
    </Popover>
  )
}
