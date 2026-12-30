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
import { naira } from "@/lib/approval"
import { FIELD_LABEL, type FieldKey } from "@/lib/proposal/fields"
import { anyOf } from "@/lib/proposal/status"
import type { Proposal } from "@/lib/types"

/** What the salesperson has to know about the approval before sending: who decides, at which stages, and why. */
export type ShownPlan = { version: number; enough: boolean; recurring: boolean; stages: { name: string; from: number | null; people: string[] }[] }

export function SubmitDialog({ proposal, missing, points, unsaved, plan, others }: {
  proposal: Proposal; missing: FieldKey[]; points: string[]; unsaved: boolean; plan: ShownPlan; others: string[]
}) {
  const { busy, error, run } = useAction()
  const [checked, setChecked] = useState(false)
  const inputs = useHasKept(inputsKey(proposal.id))
  const blocked = missing.length > 0 || unsaved || inputs || !plan.enough
  const [first] = plan.stages
  return (
    <Confirm busy={busy} error={error} disabled={blocked || (points.length > 0 && !checked)} title="Send for approval?" action="Send for approval"
      trigger={<Button size="sm">Send for approval</Button>}
      description={
        unsaved ? "You have unsaved changes. Save or discard them first."
          : inputs ? "You have changes in Inputs that are not saved. Save or discard them first."
          : missing.length ? <>Still to confirm: {missing.map((f) => FIELD_LABEL[f].toLowerCase()).join(", ")}. <Link className="text-foreground underline underline-offset-4" href={`/proposals/${proposal.id}/inputs#${missing[0]}`}>Fill these in</Link> first.</>
          : !plan.enough ? (plan.stages.length > 1 ? `This proposal goes through ${plan.stages.length} stages, each with a different person, and there are not enough people who can approve it. Ask whoever runs the app.`
            : "Nobody else can approve this proposal at the moment. Ask whoever runs the app.")
          : plan.stages.length > 1 ? `It goes through ${plan.stages.length} stages, one after the other. It is locked until the last one, but you can withdraw it.`
          : `${first.people.length > 1 ? `The app asks one person to approve this exact version: ${anyOf(first.people)}.` : `${first.people[0]} is asked to approve this exact version.`} It is locked until they decide, but you can withdraw it.`
      }
      onConfirm={(close) => run(() => submitForApproval(proposal.id, proposal.revision, points.length, plan.version), { success: "Sent for approval", then: close })}>
      {!blocked && plan.stages.length > 1 && (
        <ol className="grid gap-2 rounded-lg border p-4 text-sm">
          {plan.stages.map((s, i) => (
            <li key={i} className="[overflow-wrap:anywhere]"><span className="font-medium">{i + 1}. {s.name}</span>{s.from !== null && <span className="text-muted-foreground"> from {naira(s.from)}</span>}
              <span className="text-muted-foreground block">{anyOf(s.people)}</span></li>
          ))}
        </ol>
      )}
      {!blocked && plan.recurring && <p className="text-warning text-sm">This price may be for one part, such as a month or a branch. The stages go by the amount as it is written.</p>}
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
