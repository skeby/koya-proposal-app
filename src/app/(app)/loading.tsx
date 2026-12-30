import { SiteHeader } from "@/components/layout/site-header"
import { ListSkeleton } from "@/components/loading"
import { Skeleton } from "@/components/ui/skeleton"

/** Has the navbar and the same space around the content as every page, so nothing moves when the page comes. */
export default function Loading() {
  return (
    <>
      <SiteHeader title={<Skeleton className="h-4 w-28" />} />
      <div className="grid flex-1 content-start gap-4 p-4 lg:p-6"><Skeleton className="h-9 w-3/5 max-w-sm" /><ListSkeleton /></div>
    </>
  )
}
