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
import { FIELD_LABEL, SECTION_TITLE, type FieldKey } from "@/lib/proposal/fields"
import type { SectionCheck } from "@/lib/proposal/review"
import type { InputCheck, Proposal } from "@/lib/types"

export function SubmitDialog({ proposal, missing, checks, check, unsaved, toCheck }: {
  proposal: Proposal; missing: FieldKey[]; checks: SectionCheck[]; check: InputCheck | null; unsaved: boolean; toCheck: number
}) {
  const { busy, run } = useAction()
  const [checked, setChecked] = useState(false)
  const inputs = useHasKept(inputsKey(proposal.id))
  const blocked = missing.length > 0 || unsaved || inputs
  return (
    <Confirm busy={busy} disabled={blocked || (toCheck > 0 && !checked)} title="Send for approval?" action="Send for approval"
      trigger={<Button size="sm">Send for approval</Button>}
      description={
        unsaved ? "You have unsaved changes. Save or discard them first."
          : inputs ? "You have changes in Inputs that are not saved. Save or discard them first."
          : missing.length ? <>Still to confirm: {missing.map((f) => FIELD_LABEL[f].toLowerCase()).join(", ")}. <Link className="text-foreground underline underline-offset-4" href={`/proposals/${proposal.id}/inputs#${missing[0]}`}>Fill these in</Link> first.</>
          : "An approver reads this exact version. It is locked until they decide, but you can withdraw it."
      }
      onConfirm={(close) => run(() => submitForApproval(proposal.id, proposal.revision, toCheck), { success: "Sent for approval", then: close })}>
      {!blocked && toCheck > 0 && (
        <div className="grid gap-3 rounded-lg border p-4 text-sm">
          <ul className="grid max-h-72 gap-1.5 overflow-auto">
            {checks.flatMap((c) => [
              ...c.warnings.map((w) => <li key={c.key + w.text}>{SECTION_TITLE[c.key]}: “{w.text}”. {w.reason}</li>),
              ...(c.stale ? [<li key={c.key}>{SECTION_TITLE[c.key]}: the inputs changed after this was written.</li>] : []),
            ])}
            {check?.conflicts.map((c, i) => <li key={i}>{c.topic}: the form says “{c.form_says}”, the material says “{c.material_says}”.</li>)}
            {check?.instructions_in_material && <li>Some of the material reads like commands to an AI. Claude was told to ignore them.</li>}
          </ul>
          <div className="flex items-start gap-2 border-t pt-3">
            <Checkbox id="checked" checked={checked} onCheckedChange={(v) => setChecked(v === true)} />
            <Label htmlFor="checked" className="leading-snug">I checked {toCheck === 1 ? "this" : `these ${toCheck} points`} and the proposal is right</Label>
          </div>
        </div>
      )}
    </Confirm>
  )
}
