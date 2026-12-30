"use client"

import { useEffect, useState } from "react"

const full = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" })
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Lagos" })

function ago(ms: number, iso: string): string {
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return "just now"
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.floor(hours / 24)
  return days < 7 ? `${days} ${days === 1 ? "day" : "days"} ago` : day.format(new Date(iso))
}

/** "5 min ago", kept up to date, with the full Lagos time on hover. `bare` leaves out "ago", for how long something waits. */
export function Ago({ at, bare = false }: { at: string; bare?: boolean }) {
  const [now, setNow] = useState<number | null>(null)
  useEffect(() => {
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return <time dateTime={at} title={`${full.format(new Date(at))}, Lagos`} suppressHydrationWarning>{ago((now ?? Date.now()) - Date.parse(at), at).replace(bare ? " ago" : "", "")}</time>
}

export const When = ({ at }: { at: string }) => <time dateTime={at}>{full.format(new Date(at))}</time>
