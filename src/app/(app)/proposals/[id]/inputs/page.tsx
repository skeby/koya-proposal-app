import type { Metadata } from "next"
import { IntakeForm } from "@/components/proposal/intake-form"
import { Materials } from "@/components/proposal/materials"
import { ProposalActions } from "@/components/proposal/actions"
import { ProposalShell } from "@/components/proposal/shell"
import { pageUser } from "@/lib/auth"
import { getMaterials, getProposal, getRecipients, getSections } from "@/lib/data"
import { runIsLive } from "@/lib/proposal/status"
import { today } from "@/lib/today"

export const metadata: Metadata = { title: "Inputs" }

export default async function InputsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [me, proposal] = await Promise.all([pageUser(), getProposal(id)])
  const [materials, recipients, sections] = await Promise.all([getMaterials(id), getRecipients(), getSections(id)])
  const mine = proposal.owner_id === me.id && me.role === "salesperson"
  const readOnly = !mine || proposal.status !== "draft" || runIsLive(proposal)
  return (
    <ProposalShell proposal={proposal} tab="inputs"
      actions={<ProposalActions proposal={proposal} mine={mine} role={me.role} written={Object.keys(sections).length === 6} page="inputs" />}>
      {mine && proposal.status !== "draft" && (
        <p className="text-muted-foreground mb-6 text-sm">
          {proposal.status === "in_review" ? "These inputs are locked while the approver reads the proposal. Withdraw it to make changes." : "These inputs belong to the approved version. Choose Edit proposal to change them; it will need approval again."}
        </p>
      )}
      <div className="grid gap-10 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <IntakeForm key={JSON.stringify(proposal.intake)} me={me.id} proposal={{ id, revision: proposal.revision, intake: proposal.intake }}
          salesperson={me.full_name} today={today()} allowed={recipients.map((r) => r.email)} readOnly={readOnly} />
        <Materials id={id} items={materials} readOnly={readOnly} />
      </div>
    </ProposalShell>
  )
}
