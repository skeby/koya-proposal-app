import { Skeleton } from "@/components/ui/skeleton"

/** Stands in for a list while it loads. No space of its own around it: it takes exactly the place of the list, with rows as high as the real ones. */
export const ListSkeleton = ({ rows = 8 }: { rows?: number }) => (
  <div role="status" aria-label="Loading" className="divide-y rounded-lg border">
    {Array.from({ length: rows }, (_, i) => (
      <div key={i} className="flex items-center justify-between gap-6 px-4 py-3">
        <div className="grid flex-1 gap-2 py-0.5"><Skeleton className="h-3.5 w-2/5 max-w-52" /><Skeleton className="h-3 w-3/5 max-w-72" /></div>
        <Skeleton className="h-3.5 w-20" />
      </div>
    ))}
  </div>
)

/** The same for the text and forms of a proposal. */
export const BlockSkeleton = () => (
  <div role="status" aria-label="Loading" className="grid gap-4"><Skeleton className="h-5 w-3/5 max-w-80" /><Skeleton className="h-96" /></div>
)
