"use client"

import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { decideProposal } from "@/app/actions"
import { Confirm } from "@/components/confirm"
import { useAction } from "@/components/use-action"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import type { Proposal } from "@/lib/types"

/** `others`: addresses already saved for the same company, which make a new one worth a second look. `next`: the stage after this one, if there is one. */
export function Decision({ proposal, warnings, isNew, others, next }: { proposal: Proposal; warnings: number; isNew: boolean; others: string[]; next: string | null }) {
  const seen = { revision: proposal.revision, round: proposal.round, stage: proposal.stage ?? 1 }
  const { busy, error, run } = useAction()
  const [comment, setComment] = useState("")
  const [confirmed, setConfirmed] = useState(false)
  // If someone else decides first, this page changes under the comment. The text is given back instead of disappearing.
  const unsent = useRef("")
  unsent.current = busy ? "" : comment.trim()
  useEffect(() => {
    const page = location.pathname
    return () => {
      const text = unsent.current
      if (text) setTimeout(() => location.pathname === page && toast.warning("This proposal was decided or changed while you were typing, so your comment was not sent.", {
        description: text, duration: 60_000, action: { label: "Copy it", onClick: () => void navigator.clipboard.writeText(text) },
      }))
    }
  }, [])
  // The dialog stays open after a failure, with the comment and the tick as they were.
  return (
    <>
      <Confirm busy={busy} error={error} title="Ask for changes?" action="Send back" disabled={!comment.trim()} description="It goes back to the salesperson as a draft, with your comment."
        trigger={<Button size="sm" variant="outline">Request changes</Button>}
        onConfirm={(close) => run(() => decideProposal(proposal.id, seen, "changes_requested", comment), { success: "Sent back with your comment", then: () => { setComment(""); close() } })}>
        <div className="grid gap-2"><Label htmlFor="comment">What needs to change?</Label><Textarea id="comment" value={comment} maxLength={2000} rows={4} onChange={(e) => setComment(e.target.value)} /></div>
      </Confirm>
      <Confirm busy={busy} error={error} title={`Approve the proposal for ${proposal.company_name}?`} action="Approve" disabled={isNew && !confirmed}
        description={`${warnings ? `There ${warnings === 1 ? "is 1 point" : `are ${warnings} points`} to check, listed on this page. ` : ""}This approves the version you are reading. Any later edit removes the approval. ${next ? `Next comes ${next}, which someone else decides.` : `The salesperson sends it to ${proposal.client_email}.`}`}
        trigger={<Button size="sm">Approve</Button>}
        onConfirm={(close) => run(() => decideProposal(proposal.id, seen, "approved", "", isNew && confirmed), {
          then: ({ done, stuck, problem }) => { if (problem) toast.error(problem, { duration: 10_000 }); else if (stuck) toast.warning(`Approved, but nobody can decide ${next ?? "the next stage"} at the moment. An admin has been told.`, { duration: 10_000 }); else toast.success(done ? "Approved. The salesperson can send it now." : `Approved. It goes to ${next ?? "the next stage"} now.`); close() },
        })}>
        {isNew && (
          <div className="grid gap-3 rounded-lg border p-3 text-sm">
            <div className="flex items-start gap-2">
              <Checkbox id="save-client" checked={confirmed} onCheckedChange={(v) => setConfirmed(v === true)} />
              <Label htmlFor="save-client" className="block leading-snug font-normal [overflow-wrap:anywhere]">Save {proposal.client_name} at {proposal.company_name} as a client, and allow emails to <span className="font-medium">{proposal.client_email}</span></Label>
            </div>
            {others.length > 0 && <p className="text-warning [overflow-wrap:anywhere]">{proposal.company_name} is already saved with {others.join(", ")}. Check that this address is right too.</p>}
          </div>
        )}
      </Confirm>
    </>
  )
}
