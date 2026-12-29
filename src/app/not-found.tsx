import Link from "next/link"
import { Button } from "@/components/ui/button"

export default function NotFound() {
  return (
    <main className="flex min-h-[70svh] flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-lg font-semibold">Nothing to show here</h1>
      <p className="text-muted-foreground max-w-sm text-sm">This page does not exist, was deleted, or belongs to someone else.</p>
      <Button asChild size="sm" className="mt-2"><Link href="/proposals">Go to proposals</Link></Button>
    </main>
  )
}
