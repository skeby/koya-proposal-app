"use client"

import { useRouter } from "next/navigation"
import { startTransition } from "react"

/** For the error pages: asks the server again. Next's own reset only redraws what already failed. */
export function useRetry(reset: () => void) {
  const router = useRouter()
  return () => startTransition(() => { router.refresh(); reset() })
}
