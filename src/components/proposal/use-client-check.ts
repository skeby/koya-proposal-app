"use client"

import { useEffect, useState } from "react"
import { askAboutClient, type ClientCheck } from "@/lib/clients"

/** What the page knew when it was made, and for which client. The form may hold something else by now. */
export type FirstCheck = ClientCheck & { email: string; company: string }
const key = (email: string, company: string) => JSON.stringify([email.trim().toLowerCase(), company.trim()])

/**
 * What is known about the client in the form, asked once the person stops typing: whether they are saved, and which other proposals
 * there are for the company. Null while it is not known, and then the form says nothing about it. The database checks again before
 * anything is approved or sent.
 */
export function useClientCheck(email: string, company: string, except: string | null, first: FirstCheck | null = null): ClientCheck | null {
  const who = key(email, company), asks = company.trim() !== ""
  const [known, setKnown] = useState<{ who: string; check: ClientCheck } | null>(() => (first ? { who: key(first.email, first.company), check: first } : null))
  const have = known?.who === who
  useEffect(() => {
    if (!asks || have) return
    const stop = new AbortController()
    const timer = setTimeout(async () => {
      const check = await askAboutClient(email, company, except, stop.signal)
      if (check && !stop.signal.aborted) setKnown({ who, check })
    }, 300)
    return () => { clearTimeout(timer); stop.abort() }
  }, [who, asks, have])
  return asks && have ? known.check : null
}
