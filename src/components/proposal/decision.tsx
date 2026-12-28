"use client"

import { useState } from "react"
import { toast } from "sonner"
import { decideProposal } from "@/app/actions"
import { Confirm } from "@/components/confirm"
import { useAction } from "@/components/use-action"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import type { Proposal } from "@/lib/types"

export function Decision({ proposal, warnings }: { proposal: Proposal; warnings: number }) {
  const { busy, run } = useAction()
  const [comment, setComment] = useState("")
  return (
    <>
      <Confirm busy={busy} title="Ask for changes?" action="Send back" disabled={!comment.trim()} description="It goes back to the salesperson as a draft, with your comment."
        trigger={<Button size="sm" variant="outline">Request changes</Button>}
        onConfirm={(close) => run(() => decideProposal(proposal.id, proposal.revision, "changes_requested", comment), { success: "Sent back with your comment", then: () => { setComment(""); close() } })}>
        <div className="grid gap-2"><Label htmlFor="comment">What needs to change?</Label><Textarea id="comment" value={comment} maxLength={2000} rows={4} onChange={(e) => setComment(e.target.value)} /></div>
      </Confirm>
      <Confirm busy={busy} title={`Approve the proposal for ${proposal.company_name}?`} action="Approve"
        description={`${warnings ? `There ${warnings === 1 ? "is 1 point" : `are ${warnings} points`} to check in the text, listed on this page. ` : ""}This approves the version you are reading. Any later edit removes the approval. The salesperson sends it to ${proposal.client_email}.`}
        trigger={<Button size="sm">Approve</Button>}
        onConfirm={(close) => run(() => decideProposal(proposal.id, proposal.revision, "approved", ""), {
          then: (problem) => { if (problem) toast.error(problem, { duration: 10_000 }); else toast.success("Approved. The salesperson can send it now."); close() },
        })} />
    </>
  )
}
