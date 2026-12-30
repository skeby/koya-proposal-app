"use client"

import { FileSignatureIcon } from "lucide-react"
import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { Pager } from "@/components/pager"
import { StatusBadge } from "@/components/status-badge"
import { SwitchHere } from "@/components/switch"
import { Ago } from "@/components/time"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PAGE_SIZE, pageNumber } from "@/lib/pages"
import type { Status } from "@/lib/types"

export type Row = {
  id: string; company: string; client: string; status: Status; owner: string
  updated: string; submitted: string | null; waiting: boolean; failure: string | null; returned: boolean
  /** Who was asked to decide, if it is in review. */
  with: string
}

const FILTERS: { key: string; label: string; match: (r: Row) => boolean }[] = [
  { key: "all", label: "All", match: () => true },
  { key: "draft", label: "Drafts", match: (r) => r.status === "draft" },
  { key: "in_review", label: "In review", match: (r) => r.status === "in_review" },
  { key: "ready", label: "Approved", match: (r) => r.status === "approved" },
  { key: "sent", label: "Sent", match: (r) => r.status === "sent" },
  { key: "failed", label: "Failed", match: (r) => Boolean(r.failure) },
]

function Note({ row }: { row: Row }) {
  if (row.failure) return <span className="text-destructive">{row.failure}</span>
  if (row.returned) return <span className="text-warning">Changes requested</span>
  if (row.status === "sending") return <span className="text-warning">Being sent now</span>
  if (row.status === "in_review" && row.submitted) return <span>{row.with ? `With ${row.with}, sent` : "Nobody can decide it now, sent"} <Ago at={row.submitted} /></span>
  if (row.status === "approved") return <span>Ready to send</span>
  return null
}

/** `everyone`: the list holds other people's proposals too, so it says whose each one is. */
export function ProposalList({ rows, writes, everyone }: { rows: Row[]; writes: boolean; everyone: boolean }) {
  // The filter and the page are in the address, so Back returns to the same place. Every row is already here, so changing them is instant.
  const query = useSearchParams(), path = usePathname()
  const chosen = FILTERS.find((f) => f.key === query.get("show")) ?? FILTERS[0]
  const matching = rows.filter(chosen.match)
  const page = Math.min(pageNumber(query.get("page") ?? undefined), Math.max(1, Math.ceil(matching.length / PAGE_SIZE)))
  const shown = matching.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const setFilter = (key: string) => window.history.pushState(null, "", key === "all" ? path : `${path}?show=${key}`)

  if (rows.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon"><FileSignatureIcon /></EmptyMedia>
          <EmptyTitle>No proposals yet</EmptyTitle>
          <EmptyDescription>
            {writes ? "Add the notes from a client call to get a first draft." : "Proposals sent for approval will appear here."}
          </EmptyDescription>
        </EmptyHeader>
        {writes && <EmptyContent><Button asChild><Link href="/proposals/new">New proposal</Link></Button></EmptyContent>}
      </Empty>
    )
  }
  return (
    <div className="grid gap-4">
      <div className="-mx-4 overflow-x-auto px-4 lg:mx-0 lg:px-0">
        <Tabs value={chosen.key} onValueChange={setFilter}>
          <TabsList>
            {FILTERS.map((f) => {
              const count = rows.filter(f.match).length
              return <TabsTrigger key={f.key} value={f.key}>{f.label}<span className="text-muted-foreground text-xs tabular-nums">{count}</span></TabsTrigger>
            })}
          </TabsList>
        </Tabs>
      </div>
      {shown.length === 0 ? (
        <p className="text-muted-foreground rounded-lg border p-8 text-center text-sm">Nothing here right now.</p>
      ) : (
        <>
          <div className="hidden overflow-hidden rounded-lg border md:block">
            <Table>
              <TableHeader className="bg-muted/50">
                <TableRow>
                  <TableHead className="pl-4">Client</TableHead><TableHead>Status</TableHead>
                  {everyone && <TableHead>Salesperson</TableHead>}
                  <TableHead>Note</TableHead><TableHead className="pr-4 text-right">Last change</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((row) => (
                  <TableRow key={row.id} className="relative">
                    <TableCell className="max-w-72 py-3 pl-4">
                      <Link href={`/proposals/${row.id}`} className="block truncate font-medium after:absolute after:inset-0 focus-visible:outline-2">{row.company}</Link>
                      <span className="text-muted-foreground block truncate text-xs">{row.client}</span>
                    </TableCell>
                    <TableCell><StatusBadge status={row.status} /></TableCell>
                    {everyone && <TableCell className="max-w-40 truncate">{row.owner}</TableCell>}
                    <TableCell className="text-muted-foreground max-w-80 truncate text-sm"><Note row={row} /></TableCell>
                    <TableCell className="text-muted-foreground pr-4 text-right text-sm"><Ago at={row.updated} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <ul className="divide-y rounded-lg border md:hidden">
            {shown.map((row) => (
              <li key={row.id}>
                <Link href={`/proposals/${row.id}`} className="grid gap-1.5 p-4">
                  <span className="flex items-start justify-between gap-3"><span className="min-w-0 font-medium break-words">{row.company}</span><StatusBadge status={row.status} /></span>
                  <span className="text-muted-foreground flex justify-between gap-3 text-xs"><span className="truncate">{row.client}</span><Ago at={row.updated} /></span>
                  <span className="text-muted-foreground text-xs"><Note row={row} /></span>
                </Link>
              </li>
            ))}
          </ul>
          <SwitchHere><Pager page={page} total={matching.length} path={path} keep={chosen.key === "all" ? {} : { show: chosen.key }} /></SwitchHere>
        </>
      )}
    </div>
  )
}
