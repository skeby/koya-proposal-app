"use client"

import Link from "next/link"
import { useState } from "react"
import { submitForApproval } from "@/app/actions"
import { Confirm } from "@/components/confirm"
import { inputsKey, useHasKept } from "@/components/unsaved"
import { useAction } from "@/components/use-action"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { FIELD_LABEL, type FieldKey } from "@/lib/proposal/fields"
import { anyOf } from "@/lib/proposal/status"
import type { Proposal } from "@/lib/types"

export function SubmitDialog({ proposal, missing, points, unsaved, approvers, others }: {
  proposal: Proposal; missing: FieldKey[]; points: string[]; unsaved: boolean; approvers: string[]; others: string[]
}) {
  const { busy, error, run } = useAction()
  const [checked, setChecked] = useState(false)
  const inputs = useHasKept(inputsKey(proposal.id))
  const blocked = missing.length > 0 || unsaved || inputs
  return (
    <Confirm busy={busy} error={error} disabled={blocked || (points.length > 0 && !checked)} title="Send for approval?" action="Send for approval"
      trigger={<Button size="sm">Send for approval</Button>}
      description={
        unsaved ? "You have unsaved changes. Save or discard them first."
          : inputs ? "You have changes in Inputs that are not saved. Save or discard them first."
          : missing.length ? <>Still to confirm: {missing.map((f) => FIELD_LABEL[f].toLowerCase()).join(", ")}. <Link className="text-foreground underline underline-offset-4" href={`/proposals/${proposal.id}/inputs#${missing[0]}`}>Fill these in</Link> first.</>
          : approvers.length ? `${anyOf(approvers)} can approve this exact version. It is locked until they decide, but you can withdraw it.`
          : "Nobody else can approve proposals at the moment, so this one would have to wait. Ask whoever runs the app."
      }
      onConfirm={(close) => run(() => submitForApproval(proposal.id, proposal.revision, points.length), { success: "Sent for approval", then: close })}>
      {!blocked && others.length > 0 && (
        <p className="text-warning text-sm [overflow-wrap:anywhere]">{proposal.company_name} is saved with {others.join(", ")}. This goes to {proposal.client_email}. Check that the new address is right.</p>
      )}
      {!blocked && points.length > 0 && (
        <div className="grid gap-3 rounded-lg border p-4 text-sm">
          <ul className="grid max-h-72 gap-1.5 overflow-auto">
            {points.map((p, i) => <li key={i}>{p}</li>)}
          </ul>
          <div className="flex items-start gap-2 border-t pt-3">
            <Checkbox id="checked" checked={checked} onCheckedChange={(v) => setChecked(v === true)} />
            <Label htmlFor="checked" className="leading-snug">I checked {points.length === 1 ? "this" : `these ${points.length} points`} and the proposal is right</Label>
          </div>
        </div>
      )}
    </Confirm>
  )
}
