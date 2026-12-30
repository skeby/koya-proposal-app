"use client"

import { useState } from "react"
import { cn } from "@/lib/utils"

/** One day: how many, the date in words, the short date for the axis, and what they are worth in words. */
export type Bar = { n: number; date: string; tick: string; worth: string }

/** The height of the chart: a number that halves evenly, so the line in the middle is a whole number too. */
function roof(most: number) {
  const size = 10 ** Math.floor(Math.log10(Math.max(1, most)))
  return [2, 4, 6, 8, 10].map((n) => n * size).find((n) => n >= most) ?? most
}

/**
 * A bar for each day, with today at the right. Pointing at a day, or the arrow keys, show its date, number and value. The same is in a table
 * for screen readers. The numbers stand on the bars while there are few, and beside the lines when there are many.
 */
export function DayChart({ bars }: { bars: Bar[] }) {
  const [at, setAt] = useState<number | null>(null)
  const most = Math.max(...bars.map((b) => b.n)), top = roof(most), few = bars.filter((b) => b.n).length <= 10
  const last = bars.length - 1, shown = at === null ? null : bars[at], share = (n: number) => `${(n / top) * 100}%`
  const said = (b: Bar) => `${b.date}: ${b.n ? `${b.n} sent${b.worth && `, ${b.worth}`}` : "nothing sent"}`
  const move = (e: React.KeyboardEvent) => {
    const to = { ArrowLeft: (at ?? last + 1) - 1, ArrowRight: (at ?? last - 1) + 1, Home: 0, End: last }[e.key]
    if (e.key === "Escape") setAt(null)
    if (to === undefined) return
    e.preventDefault()
    setAt(Math.min(last, Math.max(0, to)))
  }
  return (
    <div className="flex flex-1 flex-col p-4 pt-8">
      <div className={cn("flex flex-1 flex-col", !few && "pl-7")}>
      <div role="group" tabIndex={0} aria-label="Proposals sent on each of the last 30 days. The arrow keys go from day to day." onKeyDown={move} onBlur={() => setAt(null)} onPointerLeave={() => setAt(null)}
        className="focus-visible:ring-ring/50 relative min-h-52 flex-1 rounded-sm outline-none focus-visible:ring-[3px]">
        {/* The numbers start where the title starts, and the lines behind them. */}
        {[1, 0.5, 0].map((part) => (
          <div key={part} aria-hidden className={cn("absolute inset-x-0", part && "border-t")} style={{ bottom: `${part * 100}%` }}>
            {!few && <span className="text-muted-foreground absolute -left-7 -translate-y-1/2 text-xs">{(top * part).toLocaleString("en")}</span>}
          </div>
        ))}
        <div aria-hidden className="border-muted-foreground/50 absolute inset-0 flex border-b">
          {bars.map((b, i) => (
            <div key={i} onPointerEnter={() => setAt(i)} className={cn("relative flex min-w-0 flex-1 items-end justify-center rounded-t-sm", i === at && "bg-muted/60")}>
              {/* A day without any gets a small mark, so that the days can be counted. */}
              {b.n === 0 ? <div className="bg-muted-foreground/30 h-0.5 w-[70%] max-w-6" /> : (
                <div className={cn("w-[70%] max-w-6 rounded-t transition-colors", i === at ? "bg-foreground" : at === null ? "bg-foreground/85" : "bg-foreground/40")} style={{ height: share(b.n) }}>
                  {few && i !== at && <span className="absolute inset-x-0 text-center text-xs font-medium tabular-nums" style={{ bottom: `calc(${share(b.n)} + 4px)` }}>{b.n}</span>}
                </div>
              )}
            </div>
          ))}
        </div>
        {shown && at !== null && (
          <div aria-hidden className={cn("bg-popover text-popover-foreground pointer-events-none absolute z-10 grid gap-0.5 rounded-md border px-3 py-2 text-xs whitespace-nowrap shadow-md", at < 5 ? "" : at > last - 5 ? "-translate-x-full" : "-translate-x-1/2")}
            style={{ left: `${((at + (at < 5 ? 0 : at > last - 5 ? 1 : 0.5)) / bars.length) * 100}%`, bottom: `calc(${share(shown.n)} + 8px)` }}>
            <span className="text-sm font-medium">{shown.n ? `${shown.n} sent` : "Nothing sent"}</span>
            {shown.n > 0 && shown.worth && <span>{shown.worth}</span>}
            <span className="text-muted-foreground">{shown.date}</span>
          </div>
        )}
        <p aria-live="polite" className="sr-only">{shown && said(shown)}</p>
      </div>
      <div aria-hidden className="text-muted-foreground relative mt-2 h-4 text-xs">
        {bars.map((b, i) => (last - i) % 7 === 0 && (
          <span key={i} className={cn("absolute whitespace-nowrap", i === last ? "right-0" : "-translate-x-1/2")} style={i === last ? undefined : { left: `${((i + 0.5) / bars.length) * 100}%` }}>{i === last ? "Today" : b.tick}</span>
        ))}
      </div>
      </div>
      <div className="sr-only"><table><caption>Days on which proposals were sent</caption><thead><tr><th>Day</th><th>Sent</th><th>Worth</th></tr></thead>
        <tbody>{bars.filter((b) => b.n).map((b) => <tr key={b.date}><td>{b.date}</td><td>{b.n}</td><td>{b.worth}</td></tr>)}</tbody></table></div>
    </div>
  )
}
