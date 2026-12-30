"use client"

import { BellIcon } from "lucide-react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { createContext, use, useCallback, useEffect, useEffectEvent, useRef, useState } from "react"
import { toast } from "sonner"
import { readNotifications, setNotifyByEmail } from "@/app/actions"
import { Ago } from "@/components/time"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import type { Notice } from "@/lib/notifications"
import { cn } from "@/lib/utils"

/** `latest` is the newest log entry this person can see. When it moves, something on the screen may be out of date. */
export type Pulse = { notices: Notice[]; latest: number; email: { on: boolean } | null }

const EVERY = 20_000
const Notices = createContext<{ notices: Notice[]; email: Pulse["email"]; read: (ids: number[]) => void }>({ notices: [], email: null, read: () => {} })

/** The browser's own notifications: whether they can be shown, and this browser's own switch. Storage can be blocked, so it never has to work. */
const OFF = "koya_browser_notices_off"
const allowed = () => typeof Notification !== "undefined" && Notification.permission === "granted"
function switchedOff() { try { return localStorage.getItem(OFF) === "1" } catch { return false } }

/**
 * Keeps an open page honest. Every 20 seconds it asks for one small answer: is there anything new for me? Only when
 * something changed is the page read again. `server` is what the page itself was made with, so a person's own change,
 * which already refreshed the page, does not refresh it twice.
 */
export function NoticesProvider({ server, children }: { server: Pulse; children: React.ReactNode }) {
  const router = useRouter(), path = usePathname()
  const [from, setFrom] = useState(server)
  const [pulse, setPulse] = useState(server)
  if (from !== server) { setFrom(server); setPulse(server) }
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
    } else if (allowed() && !switchedOff()) {
      // The same tag in several tabs shows one notification. On some phones a page may not show any, and throws.
      try {
        const shown = new Notification(n.title, { body: n.body, tag: `koya-${n.id}` })
        shown.onclick = () => { window.focus(); router.push(n.href); shown.close() }
      } catch {}
    }
  }

  const look = useEffectEvent(async () => {
    // Nobody is looking, and nobody asked to be called.
    if (document.visibilityState === "hidden" && (!allowed() || switchedOff())) return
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
    let last = Date.now()
    const now = () => { if (document.visibilityState === "visible" && Date.now() - last > 2_000) { last = Date.now(); void look() } }
    const timer = setInterval(() => { last = Date.now(); void look() }, EVERY)
    window.addEventListener("focus", now)
    document.addEventListener("visibilitychange", now)
    return () => { clearInterval(timer); window.removeEventListener("focus", now); document.removeEventListener("visibilitychange", now) }
  }, [])

  // Staying on the proposal for a second is reading what the bell says about it. Any sooner would also change the page
  // while the browser is still putting it together, and React would then draw it twice.
  const opened = notices.filter((n) => n.unread && path.startsWith(n.href.split("/").slice(0, 3).join("/"))).map((n) => n.id).join()
  useEffect(() => {
    if (!opened) return
    const timer = setTimeout(() => read(opened.split(",").map(Number)), 1000)
    return () => clearTimeout(timer)
  }, [opened, read])

  return <Notices value={{ notices, email: pulse.email, read }}>{children}</Notices>
}

export function Bell() {
  const { notices, email, read } = use(Notices)
  const [open, setOpen] = useState(false)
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
        <Channels email={email} />
      </PopoverContent>
    </Popover>
  )
}

/** The two other ways to be told, each with its own switch. Rendered only while the list is open, so the browser is always there. */
function Channels({ email }: { email: Pulse["email"] }) {
  const [permission, setPermission] = useState(() => (typeof Notification === "undefined" ? "missing" : Notification.permission))
  const [off, setOff] = useState(switchedOff)
  const [mail, setMail] = useState(email?.on ?? false)
  const browser = async () => {
    if (permission === "default") return setPermission(await Notification.requestPermission())
    try { if (off) localStorage.removeItem(OFF); else localStorage.setItem(OFF, "1") } catch {}
    setOff(!off)
  }
  const emails = async () => {
    setMail(!mail)
    const { ok, error } = await setNotifyByEmail(!mail).then((r) => ({ ok: r.ok, error: r.ok ? "" : r.message }), () => ({ ok: false, error: "That was not saved. Try again." }))
    if (!ok) { setMail(mail); toast.error(error) }
  }
  const on = permission === "granted" && !off
  return (
    <div className="text-muted-foreground grid gap-1 border-t px-4 py-2 text-sm">
      {permission !== "missing" && (
        <div className="flex min-h-8 items-center justify-between gap-3">
          <span>{permission === "denied" ? "Your browser blocks notifications from this site." : "On this computer, while the app is open"}</span>
          {permission !== "denied" && <Toggle on={on} label="Browser notifications" flip={browser} />}
        </div>
      )}
      <div className="flex min-h-8 items-center justify-between gap-3">
        <span>{email ? "By email" : "By email: no address is set for you yet"}</span>
        {email && <Toggle on={mail} label="Email notifications" flip={emails} />}
      </div>
    </div>
  )
}

const Toggle = ({ on, label, flip }: { on: boolean; label: string; flip: () => void }) => (
  <Button size="sm" variant={on ? "secondary" : "outline"} className="h-7 w-12" role="switch" aria-checked={on} aria-label={label} onClick={flip}>{on ? "On" : "Off"}</Button>
)
