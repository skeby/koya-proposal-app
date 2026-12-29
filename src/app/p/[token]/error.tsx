"use client"

import { useRetry } from "@/components/use-retry"

/** What a client sees if the proposal cannot be read right now. They have no one to ask but us. */
export default function ClientError({ reset }: { reset: () => void }) {
  const retry = useRetry(reset)
  return (
    <main className="paper flex min-h-svh items-center justify-center p-6 text-center">
      <div className="max-w-sm"><h1 className="text-lg font-semibold">The proposal could not be opened</h1>
        <p className="text-muted-foreground mt-2 text-sm">This is a problem on our side. Try again in a few minutes, or open the PDF attached to our email. If it keeps happening, reply to that email.</p>
        <button type="button" className="mt-5 rounded-md border px-3 py-1.5 text-sm hover:bg-neutral-50" onClick={retry}>Try again</button></div>
    </main>
  )
}
