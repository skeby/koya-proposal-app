import Link from "next/link"
import { SiteHeader } from "@/components/layout/site-header"
import { StatusBadge } from "@/components/status-badge"
import { cn } from "@/lib/utils"
import type { Proposal } from "@/lib/types"

const TABS = [
  { key: "proposal", label: "Proposal", path: "" },
  { key: "inputs", label: "Inputs", path: "/inputs" },
  { key: "email", label: "Email", path: "/email" },
  { key: "activity", label: "Activity", path: "/activity" },
] as const

/** Navbar and tabs shared by the four pages of one proposal. */
export function ProposalShell({ proposal, tab, actions, children }: {
  proposal: Proposal; tab: (typeof TABS)[number]["key"]; actions?: React.ReactNode; children: React.ReactNode
}) {
  return (
    <>
      <SiteHeader title={proposal.company_name} status={<StatusBadge status={proposal.status} />}>{actions}</SiteHeader>
      <nav aria-label="Proposal pages" className="flex gap-1 overflow-x-auto border-b px-3 lg:px-5">
        {TABS.map((t) => (
          <Link key={t.key} href={`/proposals/${proposal.id}${t.path}`} aria-current={t.key === tab ? "page" : undefined}
            className={cn("border-b-2 px-3 py-2.5 text-sm whitespace-nowrap transition-colors",
              t.key === tab ? "border-foreground font-medium" : "text-muted-foreground hover:text-foreground border-transparent")}>
            {t.label}
          </Link>
        ))}
      </nav>
      <div className="flex-1 p-4 lg:p-6">{children}</div>
    </>
  )
}
