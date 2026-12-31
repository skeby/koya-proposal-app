import { SiteHeader } from "@/components/layout/site-header"
import { BlockSkeleton } from "@/components/loading"
import { DeleteProposal } from "@/components/proposal/delete-proposal"
import { StatusBadge } from "@/components/status-badge"
import { Switch, SwitchBody, SwitchLink } from "@/components/switch"
import { pageUser } from "@/lib/auth"
import { getDeliveries, namesOf } from "@/lib/data"
import { can } from "@/lib/permissions"
import { runIsLive } from "@/lib/proposal/status"
import type { Proposal } from "@/lib/types"

const TABS = [
  { key: "proposal", label: "Proposal", path: "" },
  { key: "inputs", label: "Inputs", path: "/inputs" },
  { key: "email", label: "Email", path: "/email" },
  { key: "activity", label: "Activity", path: "/activity" },
] as const

/** Navbar and tabs shared by the four pages of one proposal. */
export async function ProposalShell({ proposal, tab, actions, children }: {
  proposal: Proposal; tab: (typeof TABS)[number]["key"]; actions?: React.ReactNode; children: React.ReactNode
}) {
  const [me, deliveries, names] = await Promise.all([pageUser(), getDeliveries(proposal.id), namesOf([proposal.owner_id])])
  const own = proposal.owner_id === me.id
  // A proposal that went to a client stays, as the record of what they got.
  const deletable = can(me, own ? "write_proposals" : "delete_proposals") && !deliveries.some((d) => d.first_attempt_at) && !runIsLive(proposal)
  return (
    <Switch>
      {/* The navbar and the tabs stay in view together. On phones the navbar can be two rows high, so the tabs cannot have a fixed place of their own. */}
      <div className="bg-background sticky top-0 z-20 md:rounded-t-xl">
        <SiteHeader title={proposal.company_name} status={<StatusBadge status={proposal.status} />}
          extra={deletable && <DeleteProposal id={proposal.id} company={proposal.company_name} owner={own ? null : names[proposal.owner_id] ?? "someone else"} waiting={proposal.status === "in_review"} />}>{actions}</SiteHeader>
        <nav aria-label="Proposal pages" className="flex gap-1 overflow-x-auto border-b px-3 lg:px-5">
          {TABS.map((t) => (
            <SwitchLink key={t.key} href={`/proposals/${proposal.id}${t.path}`} on={t.key === tab} className="border-b-2 px-3 py-2.5 text-sm whitespace-nowrap transition-colors"
              classOn="border-foreground font-medium" classOff="text-muted-foreground hover:text-foreground border-transparent">{t.label}</SwitchLink>
          ))}
        </nav>
      </div>
      {/* The full width for each part inside SwitchBody: in a column, one that is centred would shrink to its longest line. */}
      <div className="flex flex-1 flex-col p-4 lg:p-6 [&>.contents>*]:w-full"><SwitchBody fallback={<BlockSkeleton />}>{children}</SwitchBody></div>
    </Switch>
  )
}
