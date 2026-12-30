import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { after } from "next/server"
import { PlusIcon } from "lucide-react"
import { SiteHeader } from "@/components/layout/site-header"
import { ListSkeleton } from "@/components/loading"
import { Pager } from "@/components/pager"
import { ProposalList, type Row } from "@/components/proposal/proposal-list"
import { ProposalTabs } from "@/components/proposal/proposal-tabs"
import { SearchBox } from "@/components/search-box"
import { Switch, SwitchBody } from "@/components/switch"
import { Button } from "@/components/ui/button"
import { pageUser } from "@/lib/auth"
import { checkRecentEmails } from "@/lib/email/reports"
import { openFailure } from "@/lib/dashboard"
import { listProposals } from "@/lib/data"
import { PAGE_SIZE, pageNumber, searchText } from "@/lib/pages"
import { can } from "@/lib/permissions"
import { FILTERS, listPath } from "@/lib/proposal/filters"
import { anyOf } from "@/lib/proposal/status"

export const metadata: Metadata = { title: "Proposals" }

export default async function ProposalsPage({ searchParams }: { searchParams: Promise<{ page?: string | string[]; show?: string | string[]; q?: string | string[] }> }) {
  const query = await searchParams, page = pageNumber(query.page), text = searchText(query.q)
  const show = FILTERS.find((f) => f.key === query.show)?.key ?? "all"
  const me = await pageUser()
  // Nobody has to open the right page for a bounce to be noticed.
  after(checkRecentEmails)
  const { counts, rows: found } = await listProposals(show, page, text)
  // Past the last page, for example from an old link.
  const last = Math.max(1, Math.ceil(counts[show] / PAGE_SIZE))
  if (page > last) redirect(listPath(show, text, last))
  const rows: Row[] = found.map((p) => ({
    id: p.id, company: p.company_name, client: p.client_name, status: p.status, owner: p.owner, updated: p.updated_at, submitted: p.submitted_at,
    failure: openFailure(p)?.text ?? null, returned: Boolean(p.returned_at), with: anyOf(p.asked),
  }))
  const writes = can(me, "write_proposals"), everyone = can(me, "see_all_proposals")
  return (
    <>
      <SiteHeader title="Proposals">
        {writes && <Button asChild size="sm"><Link href="/proposals/new"><PlusIcon />New proposal</Link></Button>}
      </SiteHeader>
      <Switch><div className="grid flex-1 content-start gap-4 p-4 lg:p-6">
        {(counts.all > 0 || text) && (
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-3">
            <ProposalTabs show={show} text={text} counts={counts} />
            <SearchBox className="sm:max-w-xs" text={text} path="/proposals" keep={show === "all" ? {} : { show }} label="Search the proposals" placeholder={everyone ? "Search by client or salesperson" : "Search by company, name or email"} />
          </div>
        )}
        <SwitchBody fallback={<ListSkeleton />}><ProposalList rows={rows} none={counts.all === 0 && !text} found={text ? counts.all : null} writes={writes} everyone={everyone} /></SwitchBody>
        <Pager page={page} total={counts[show]} path="/proposals" keep={{ ...(show !== "all" && { show }), ...(text && { q: text }) }} />
      </div></Switch>
    </>
  )
}
