"use client"

import { FileTextIcon } from "lucide-react"
import Link from "next/link"
import { useState } from "react"
import { StatusBadge } from "@/components/status-badge"
import { Ago } from "@/components/time"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { Status } from "@/lib/types"

export type Row = {
  id: string; company: string; client: string; status: Status; owner: string
  updated: string; submitted: string | null; waiting: boolean; failure: string | null; returned: boolean
}

const FILTERS: { key: string; label: string; match: (r: Row) => boolean }[] = [
  { key: "all", label: "All", match: () => true },
  { key: "draft", label: "Drafts", match: (r) => r.status === "draft" },
  { key: "in_review", label: "In review", match: (r) => r.status === "in_review" },
  { key: "ready", label: "Approved", match: (r) => r.status === "approved" },
  { key: "sent", label: "Sent", match: (r) => r.status === "sent" },
  { key: "failed", label: "Failed", match: (r) => r.status === "delivery_failed" || r.status === "sending" || Boolean(r.failure) },
]

function Note({ row }: { row: Row }) {
  if (row.failure) return <span className="text-destructive">Last run failed: {row.failure}</span>
  if (row.returned) return <span className="text-warning">Changes requested</span>
  if (row.status === "delivery_failed") return <span className="text-destructive">Open it to see why and retry</span>
  if (row.status === "sending") return <span className="text-warning">Unfinished send</span>
  if (row.status === "in_review" && row.submitted) return <span>Waiting since <Ago at={row.submitted} /></span>
  if (row.status === "approved") return <span>Ready to send</span>
  return null
}

/** `everyone`: the list holds other people's proposals too, so it says whose each one is. */
export function ProposalList({ rows, writes, everyone }: { rows: Row[]; writes: boolean; everyone: boolean }) {
  const [filter, setFilter] = useState("all")
  const shown = rows.filter(FILTERS.find((f) => f.key === filter)!.match)

  if (rows.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon"><FileTextIcon /></EmptyMedia>
          <EmptyTitle>No proposals yet</EmptyTitle>
          <EmptyDescription>
            {writes ? "Add the notes from a client call and Claude writes the first draft." : "Proposals sent for approval will appear here."}
          </EmptyDescription>
        </EmptyHeader>
        {writes && <EmptyContent><Button asChild><Link href="/proposals/new">New proposal</Link></Button></EmptyContent>}
      </Empty>
    )
  }
  return (
    <div className="grid gap-4">
      <div className="-mx-4 overflow-x-auto px-4 lg:mx-0 lg:px-0">
        <Tabs value={filter} onValueChange={setFilter}>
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
        </>
      )}
    </div>
  )
}
