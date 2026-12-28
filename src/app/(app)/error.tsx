"use client"

import { Button } from "@/components/ui/button"

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="flex min-h-[70svh] flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-lg font-semibold">This page could not load</h1>
      <p className="text-muted-foreground max-w-sm text-sm">The app could not read its data. Your saved work is not affected.{error.digest && ` Reference: ${error.digest}`}</p>
      <Button size="sm" className="mt-2" onClick={reset}>Try again</Button>
    </div>
  )
}
