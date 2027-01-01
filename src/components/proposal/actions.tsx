"use client"

import { CopyPlusIcon, PencilLineIcon, SearchCheckIcon, WandSparklesIcon } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect } from "react"
import { toast } from "sonner"
import { checkProposalInputs, generateProposal, reopenProposal, startByHand, withdrawProposal } from "@/app/actions"
import { Confirm } from "@/components/confirm"
import { inputsKey, sectionsKey, useHasKept } from "@/components/unsaved"
import { useAction } from "@/components/use-action"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { runIsLive } from "@/lib/proposal/status"
import type { Proposal } from "@/lib/types"

/** Says so, and returns true, if something typed on this proposal is not saved yet. The sections would be written without it. */
function useUnsavedStop(id: string) {
  const inputs = useHasKept(inputsKey(id)), sections = useHasKept(sectionsKey(id))
  return () => {
    if (inputs || sections) toast.error(`You have ${inputs ? "changes in Inputs" : "text in a section"} that ${inputs ? "are" : "is"} not saved. Save or discard ${inputs ? "them" : "it"} first.`, { duration: 8000 })
    return inputs || sections
  }
}

export function GenerateButton({ proposal, anyway = false, label = "Generate proposal", variant = "default", confirm }: {
  proposal: Pick<Proposal, "id">; anyway?: boolean; label?: string; variant?: "default" | "outline"; confirm?: string
}) {
  const { busy, run } = useAction()
  const router = useRouter()
  const unsaved = useUnsavedStop(proposal.id)
  const start = (close?: () => void) => {
    if (unsaved()) return close?.()
    run(() => generateProposal(proposal.id, anyway), { then: () => { close?.(); router.push(`/proposals/${proposal.id}`) }, failed: close })
  }
  const button = (
    <Button size="sm" variant={variant} disabled={busy} onClick={confirm ? undefined : () => start()}>
      {busy ? <Spinner /> : <WandSparklesIcon />}{busy ? "Writing…" : label}
    </Button>
  )
  return confirm ? <Confirm busy={busy} title={`${label}?`} action={label} description={confirm} trigger={button} onConfirm={start} /> : button
}

/** Starts the sections with the words of the form, so a proposal never has to wait until writing is available. */
export function ByHandButton({ id }: { id: string }) {
  const { busy, run } = useAction()
  const router = useRouter()
  const unsaved = useUnsavedStop(id)
  return (
    <Button size="sm" variant="outline" disabled={busy} onClick={() => { if (!unsaved()) run(() => startByHand(id), { then: () => router.push(`/proposals/${id}`) }) }}>
      {busy ? <Spinner /> : <PencilLineIcon />}Write it yourself
    </Button>
  )
}

export function CheckButton({ id }: { id: string }) {
  const { busy, run } = useAction()
  return (
    <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => checkProposalInputs(id), { success: "Inputs checked" })}>
      {busy ? <Spinner /> : <SearchCheckIcon />}{busy ? "Checking…" : "Check the inputs"}
    </Button>
  )
}

/** Reloads the page's data while Claude is writing in another tab or after a refresh. */
export function WatchRun() {
  const router = useRouter()
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 4000)
    return () => clearInterval(timer)
  }, [router])
  return null
}

export function EditButton({ proposal }: { proposal: Proposal }) {
  const { busy, error, run } = useAction()
  const router = useRouter()
  const sent = proposal.status === "sent"
  return (
    <Confirm busy={busy} error={error} title={sent ? "Start a new version?" : "Edit this proposal?"} action={sent ? "Start new version" : "Edit proposal"}
      description={sent
        ? "The client keeps the version they have until you send the new one. The new version needs approval first."
        : "This removes the approval. The proposal needs approval again before you can send it."}
      trigger={<Button size="sm" variant="outline">{sent ? <CopyPlusIcon /> : <PencilLineIcon />}{sent ? "New version" : "Edit proposal"}</Button>}
      onConfirm={(close) => run(() => reopenProposal(proposal.id), { then: () => { close(); router.push(`/proposals/${proposal.id}`) } })} />
  )
}

/** The main action in the navbar, which depends on where the proposal is and who is looking. */
export function ProposalActions({ proposal, mine, decides, written, byHand, page, children }: {
  proposal: Proposal; mine: boolean; decides: boolean; written: boolean
  /** It was started by hand, and nobody had the whole proposal generated since. */
  byHand: boolean; page: "proposal" | "inputs" | "email" | "activity"; children?: React.ReactNode
}) {
  const { busy, error, run } = useAction()
  const base = `/proposals/${proposal.id}`
  if (!mine) {
    if (decides && proposal.status === "in_review" && page !== "proposal") {
      return <Button asChild size="sm"><Link href={base}>Review and decide</Link></Button>
    }
    return <>{children}</>
  }
  if (runIsLive(proposal)) return <span className="text-muted-foreground flex items-center gap-2 text-sm"><Spinner />Writing…<WatchRun /></span>

  switch (proposal.status) {
    case "draft":
      if (!written) return <><ByHandButton id={proposal.id} /><GenerateButton proposal={proposal} /></>
      // On the proposal page the editor puts "Send for approval" here, because it knows about unsaved text.
      return (
        <>
          {byHand && (
            <GenerateButton proposal={proposal} anyway variant="outline" confirm="All six sections are written from the form and the notes. The text you have now stays in each section's history." />
          )}
          {page === "proposal" ? <div id="page-action" className="hidden lg:block" /> : <Button asChild size="sm"><Link href={base}>Open the proposal</Link></Button>}
        </>
      )
    case "in_review":
      return (
        <Confirm busy={busy} error={error} title="Withdraw from approval?" action="Withdraw" description="It goes back to Draft so you can edit it. You will need to send it for approval again."
          trigger={<Button size="sm" variant="outline">Withdraw</Button>}
          onConfirm={(close) => run(() => withdrawProposal(proposal.id), { success: "Withdrawn. You can edit it now.", then: close })} />
      )
    case "approved":
      return <><EditButton proposal={proposal} />{page !== "email" && <Button asChild size="sm"><Link href={`${base}/email`}>Check and send</Link></Button>}</>
    case "sending":
    case "delivery_failed":
      return <>{proposal.status === "delivery_failed" && <EditButton proposal={proposal} />}{page !== "email" && <Button asChild size="sm"><Link href={`${base}/email`}>See what failed</Link></Button>}</>
    case "sent":
      return <EditButton proposal={proposal} />
  }
}
