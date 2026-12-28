import { Skeleton } from "@/components/ui/skeleton"

export default function Loading() {
  return <div className="grid gap-4 p-4 lg:p-6" role="status" aria-label="Loading"><Skeleton className="h-8 w-56" /><Skeleton className="h-64" /></div>
}
