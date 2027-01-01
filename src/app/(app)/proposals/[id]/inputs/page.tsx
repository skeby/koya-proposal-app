import type { Metadata } from "next"
import { OctagonXIcon, TriangleAlertIcon } from "lucide-react"
import { SavedInputs } from "@/components/proposal/intake-form"
import { Materials } from "@/components/proposal/materials"
import { ProposalActions } from "@/components/proposal/actions"
import { ProposalShell } from "@/components/proposal/shell"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { pageUser } from "@/lib/auth"
import { approvalState, clientCheck, colleagueHasOne, getMaterials, getProposal, getSections, getStarts } from "@/lib/data"
import { onProposal } from "@/lib/permissions"
import { currentCheck, neverGenerated } from "@/lib/proposal/review"
import { runIsLive, runProblem } from "@/lib/proposal/status"
import { today } from "@/lib/today"

export const metadata: Metadata = { title: "Inputs" }

export default async function InputsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [me, proposal] = await Promise.all([pageUser(), getProposal(id)])
  const [materials, check, sections, shared, starts] = await Promise.all([getMaterials(id), clientCheck(proposal.client_email, proposal.company_name, id), getSections(id), colleagueHasOne(id), getStarts(id)])
  const { mine } = onProposal(me, proposal), decides = Boolean((await approvalState(id))?.mine)
  const problem = runProblem(proposal)
  const readOnly = !mine || proposal.status !== "draft" || runIsLive(proposal)
  return (
    <ProposalShell proposal={proposal} tab="inputs"
      actions={<ProposalActions proposal={proposal} mine={mine} decides={decides} written={Object.keys(sections).length === 6} byHand={neverGenerated(starts)} page="inputs" />}>
      {mine && proposal.status !== "draft" && (
        <p className="text-muted-foreground mb-6 text-sm">
          {proposal.status === "in_review" ? "These inputs are locked while the approver reads the proposal. Withdraw it to make changes." : "These inputs belong to the approved version. Choose Edit proposal to change them; it will need approval again."}
        </p>
      )}
      {mine && problem && (
        <Alert variant="destructive" className="mb-6"><OctagonXIcon /><AlertTitle>The last run failed</AlertTitle><AlertDescription>{problem}</AlertDescription></Alert>
      )}
      {mine && shared && proposal.status !== "sent" && (
        <Alert className="border-warning/40 mb-6"><TriangleAlertIcon className="text-warning" /><AlertTitle>A colleague also has a proposal for this client</AlertTitle>
          <AlertDescription>It has the same company and email address. Speak to your approver before you send a second one.</AlertDescription></Alert>
      )}
      {/* Down to the very end of the page, because the bar to save stands there. */}
      <div className="-mb-4 flex flex-1 flex-col lg:-mb-6">
        <SavedInputs proposal={{ id, revision: proposal.revision, intake: proposal.intake }} today={today()} check={check} readOnly={readOnly}>
          <Materials id={id} items={materials} readOnly={readOnly} quotes={(currentCheck(proposal)?.conflicts ?? []).map((c) => c.material_says)} />
        </SavedInputs>
      </div>
    </ProposalShell>
  )
}
