import Link from "next/link"
import { cn } from "@/lib/utils"

/**
 * The dashboard has one grid: four columns with the same space between them. A step takes one of them and every other card two, so all
 * edges stand under each other. On a smaller window the steps are two by two, and every other card takes one of the
 * two columns. Cards beside each other are equally high. The page and what is shown while it loads both use this.
 */
export const GRID = "grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4"
export const STEP = "flex min-w-0 flex-col gap-1.5 rounded-lg border p-4"
export const CARD = "@container col-span-2 flex min-w-0 flex-col rounded-lg border lg:col-span-1 xl:col-span-2"
export const HEAD = "flex h-12 shrink-0 items-center justify-between gap-4 border-b px-4"

/** One card, with its title in a bar of the same height as every other. */
export function Card({ title, count, note, link, className, children }: { title: string; count?: number; note?: string; link?: { href: string; text: string }; className?: string; children: React.ReactNode }) {
  return (
    <section className={cn(CARD, className)}>
      <div className={HEAD}>
        <h2 className="flex items-baseline gap-2 font-medium">{title}{count ? <span className="text-muted-foreground text-sm font-normal">{count.toLocaleString("en")}</span> : null}</h2>
        {note && <span className="text-muted-foreground text-sm">{note}</span>}
        {link && <Link href={link.href} className="text-muted-foreground hover:text-foreground text-sm underline underline-offset-4">{link.text}</Link>}
      </div>
      {children}
    </section>
  )
}
