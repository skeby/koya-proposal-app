import { GRID, HEAD, STEP } from "@/components/dashboard/card"
import { SiteHeader } from "@/components/layout/site-header"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

/** The same grid as the page, so every card is where it will be. */
export default function Loading() {
  return (
    <>
      <SiteHeader title={<Skeleton className="h-4 w-28" />} />
      <div role="status" aria-label="Loading" className={cn(GRID, "flex-1 content-start p-4 lg:p-6")}>
        {[1, 2, 3, 4].map((n) => <div key={n} className={STEP}><Skeleton className="my-0.5 h-4 w-16" /><Skeleton className="my-1 h-7 w-24" /><Skeleton className="my-0.5 h-4 w-4/5" /></div>)}
        {["min-h-[23.4rem]", "min-h-[23.4rem]", "min-h-80", "min-h-80"].map((height, n) => (
          <div key={n} className={cn("col-span-2 flex flex-col rounded-lg border", height)}><div className={HEAD}><Skeleton className="h-4 w-28" /></div>
            <div className="flex flex-1 flex-col justify-evenly gap-4 p-4">{[1, 2, 3, 4].map((m) => <div key={m} className="grid gap-2"><Skeleton className="h-3.5 w-2/5" /><Skeleton className="h-3 w-3/5" /></div>)}</div></div>
        ))}
      </div>
    </>
  )
}
