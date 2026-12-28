"use client"

import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { checkDelivery } from "@/app/actions"
import type { DeliveryCheck } from "@/lib/email/reports"

const TRIES = 8

/** After a send, asks every few seconds whether the email arrived, for about a minute. */
export function DeliveryWatch({ proposal, delivery }: { proposal: string; delivery: string }) {
  const router = useRouter()
  const [state, setState] = useState<DeliveryCheck | "done">("waiting")
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>, stopped = false, tries = 0
    const ask = async () => {
      const answer = await checkDelivery(proposal, delivery).catch(() => "failed" as const)
      if (stopped) return
      if (answer === "settled") return router.refresh()
      if (answer !== "waiting") return setState(answer)
      if (++tries < TRIES) timer = setTimeout(ask, 7000)
      else setState("done")
    }
    ask()
    return () => { stopped = true; clearTimeout(timer) }
  }, [proposal, delivery, router])

  return (
    <span role="status">
      {state === "waiting" ? "Checking with Resend that it was delivered…"
        : state === "no_access" ? "The app cannot see whether it was delivered, because its Resend key can only send."
        : state === "failed" ? "Resend could not be reached to confirm the delivery. Reload the page to check again."
        : "Not confirmed as delivered yet. Some mail servers take a while, so check again later."}
    </span>
  )
}
