"use client"

import { Trash2Icon } from "lucide-react"
import { useRouter } from "next/navigation"
import { deleteProposal } from "@/app/actions"
import { Confirm } from "@/components/confirm"
import { inputsKey, keep, sectionsKey } from "@/components/unsaved"
import { useAction } from "@/components/use-action"
import { Button } from "@/components/ui/button"

/** Shown only for a proposal that was never sent. The database checks that again. */
export function DeleteProposal({ id, company, owner, waiting }: { id: string; company: string; /** Whose it is, if not this person's. */ owner: string | null; waiting: boolean }) {
  const { busy, error, run } = useAction()
  const router = useRouter()
  return (
    <Confirm busy={busy} error={error} danger title={`Delete the proposal for ${company}?`} action="Delete"
      description={<>{owner && <>This is {owner}&apos;s proposal. </>}Its inputs, notes, files and all six sections are removed for good. {waiting && "The approver can no longer open it. "}Activity keeps its history and shows who deleted it.</>}
      trigger={<Button variant="ghost" size="icon" className="size-8" aria-label="Delete this proposal" title="Delete this proposal"><Trash2Icon /></Button>}
      onConfirm={(close) => run(() => deleteProposal(id), {
        success: `Deleted the proposal for ${company}`,
        // Text that was typed but not saved goes too, or closing the tab would keep asking about it.
        then: () => { keep(inputsKey(id), undefined); keep(sectionsKey(id), undefined); close(); router.replace("/proposals"); router.refresh() },
      })} />
  )
}
