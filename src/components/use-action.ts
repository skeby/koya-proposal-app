"use client"

import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { toast } from "sonner"
import type { Result } from "@/lib/errors"

/** Runs a server action once at a time, shows its message, and keeps the last failure on the page. */
export function useAction() {
  const [busy, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()

  function run<T>(action: () => Promise<Result<T>>, options: { success?: string; quiet?: boolean; then?: (data: T) => void; failed?: () => void } = {}) {
    if (busy) return
    start(async () => {
      setError(null)
      let result: Result<T>
      try {
        result = await action()
      } catch {
        result = { ok: false, message: "The connection dropped. Reload the page to see whether it went through." }
      }
      if (result.ok) {
        if (options.success) toast.success(options.success)
        options.then?.(result.data)
      } else {
        setError(result.message)
        options.failed?.()
        if (!options.quiet) toast.error(result.message, { duration: 8000 })
        router.refresh()
      }
    })
  }
  return { busy, error, run, clear: () => setError(null) }
}
