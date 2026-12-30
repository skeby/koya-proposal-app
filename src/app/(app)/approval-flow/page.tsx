import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { FlowEditor } from "@/components/flow-editor"
import { SiteHeader } from "@/components/layout/site-header"
import { pageUser } from "@/lib/auth"
import { approvers, flowHasPeople, getApprovalFlow } from "@/lib/data"
import { can } from "@/lib/permissions"

export const metadata: Metadata = { title: "Approval flow" }

/** The stages that every proposal goes through. For the whole company, so only for those whose role allows it. */
export default async function ApprovalFlowPage() {
  const me = await pageUser()
  if (!can(me, "set_approval_flow")) redirect("/dashboard")
  const [flow, people, enough] = await Promise.all([getApprovalFlow(), approvers(), flowHasPeople()])
  return (
    <>
      <SiteHeader title="Approval flow" />
      <div className="@container flex flex-1 flex-col p-4 pb-0 lg:p-6 lg:pb-0"><FlowEditor key={flow.version} flow={flow} enough={enough} people={people.map((p) => ({ id: p.id, name: p.full_name }))} /></div>
    </>
  )
}
