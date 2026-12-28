import type { Metadata } from "next"
import { ProposalActions } from "@/components/proposal/actions"
import { EmailPreview } from "@/components/proposal/email-preview"
import { SendPanel } from "@/components/proposal/send-panel"
import { ProposalShell } from "@/components/proposal/shell"
import { pageUser } from "@/lib/auth"
import { contentOf, getApprovals, getDeliveries, getProposal, getRecipients, getSections, people } from "@/lib/data"
import { buildClientEmail, clientLink } from "@/lib/delivery"
import { emailFingerprint } from "@/lib/email/render"

export const metadata: Metadata = { title: "Email" }

export default async function EmailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [me, proposal] = await Promise.all([pageUser(), getProposal(id)])
  const [sections, deliveries, approvals, recipients, names] = await Promise.all([getSections(id), getDeliveries(id), getApprovals(id), getRecipients(), people()])
  const mine = proposal.owner_id === me.id && me.role === "salesperson"
  const delivery = deliveries[0] ?? null
  const live = proposal.status !== "draft" && proposal.status !== "in_review"
  const approval = live ? approvals.find((a) => a.id === delivery?.approval_id) : undefined

  // Once approved, the preview is built from the approved copy, the same one Send uses.
  const email = await buildClientEmail(proposal, approval?.content ?? contentOf(proposal, sections), approval ? delivery!.token : null)
  return (
    <ProposalShell proposal={proposal} tab="email"
      actions={<ProposalActions proposal={proposal} mine={mine} role={me.role} written={Object.keys(sections).length === 6} page="email" />}>
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <EmailPreview email={email} note={approval ? "This is the exact email. The wording comes from the template and cannot be changed here."
          : "This is how the email looks with the current inputs. The private link is created on approval."} />
        <SendPanel id={id} status={proposal.status} mine={mine} approver={me.role === "approver"} approvedBy={approval ? names[approval.decided_by]?.full_name ?? null : null}
          delivery={approval ? delivery : null} to={email.to} allowed={recipients.some((r) => r.email === email.to)} missing={email.missing}
          seen={approval ? emailFingerprint(email, delivery!.pdf_path) : null} link={approval ? clientLink(delivery!.token) : null}
          earlier={deliveries.filter((d) => d.first_attempt_at && !(approval && d.id === delivery?.id)).map((d) => ({ id: d.id, on: d.link_enabled, link: clientLink(d.token), at: d.sent_at ?? d.first_attempt_at! }))} />
      </div>
    </ProposalShell>
  )
}
