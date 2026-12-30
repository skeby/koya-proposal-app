"use client"

import { ContactRoundIcon, PlusIcon, Trash2Icon } from "lucide-react"
import Link from "next/link"
import { useState } from "react"
import { addClient, removeClient } from "@/app/actions"
import { Confirm } from "@/components/confirm"
import { Ago } from "@/components/time"
import { useAction } from "@/components/use-action"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { odd, refuse } from "@/lib/proposal/terms"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

export type ClientRow = { id: string; name: string; company: string; email: string; by: string; at: string }

const FIELDS = [
  { key: "company_name", label: "Company", type: "text" }, { key: "client_name", label: "Client name", type: "text" }, { key: "client_email", label: "Email", type: "email" },
] as const
const BLANK = { company_name: "", client_name: "", client_email: "" }

export function AddClient() {
  const { busy, error, run, clear } = useAction()
  const [open, setOpen] = useState(false)
  const [values, setValues] = useState(BLANK)
  const change = (next: boolean) => { if (busy) return; setOpen(next); clear(); if (!next) setValues(BLANK) }
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger asChild><Button size="sm"><PlusIcon />Add client</Button></DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form noValidate className="grid gap-4" onSubmit={(e) => { e.preventDefault(); run(() => addClient(values), { success: `Added ${values.company_name.trim()}`, quiet: true, then: () => { setOpen(false); setValues(BLANK) } }) }}>
          <DialogHeader><DialogTitle>Add a client</DialogTitle><DialogDescription>The app may then email approved proposals to this address.</DialogDescription></DialogHeader>
          {FIELDS.map((f) => (
            <div key={f.key} className="grid gap-2"><Label htmlFor={`add-${f.key}`}>{f.label}</Label>
              <Input id={`add-${f.key}`} type={f.type} autoComplete="off" value={values[f.key]} onChange={(e) => { setValues((v) => ({ ...v, [f.key]: e.target.value })); clear() }} />
              {odd(f.key, values[f.key]) && !refuse(f.key, values[f.key]) && <p className="text-warning text-xs">{odd(f.key, values[f.key])}</p>}</div>
          ))}
          <p role="alert" className="text-destructive text-sm empty:hidden">{error}</p>
          <DialogFooter><Button type="submit" disabled={busy}>{busy && <Spinner />}Add client</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function ClientList({ rows, searched, manages, writes }: { rows: ClientRow[]; searched: boolean; manages: boolean; writes: boolean }) {
  const { busy, run } = useAction()
  if (!rows.length) {
    return (
      <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><ContactRoundIcon /></EmptyMedia><EmptyTitle>{searched ? "No client matches" : "No clients yet"}</EmptyTitle>
        <EmptyDescription>{searched ? "Try part of the company, the person's name or the address." : "A client is saved here when their first proposal is approved."}</EmptyDescription></EmptyHeader></Empty>
    )
  }
  const actions = (c: ClientRow) => (
    <div className="flex items-center justify-end gap-1">
      {writes && <Button asChild size="sm" variant="outline"><Link href={`/proposals/new?client=${c.id}`}>New proposal<span className="sr-only"> for {c.company}</span></Link></Button>}
      {manages && (
        <Confirm busy={busy} title={`Remove ${c.company}?`} action="Remove" description={`The app will no longer email ${c.email} for ${c.company}, including approved proposals that are not sent yet. Existing proposals keep their details.`}
          trigger={<Button variant="ghost" size="icon" className="size-8" aria-label={`Remove ${c.name} at ${c.company}`}><Trash2Icon /></Button>}
          onConfirm={(close) => run(() => removeClient(c.id), { success: `Removed ${c.company}`, then: close, failed: close })} />
      )}
    </div>
  )
  return (
    <>
      <div className="hidden overflow-hidden rounded-lg border md:block">
        <Table>
          <TableHeader className="bg-muted/50"><TableRow><TableHead className="pl-4">Company</TableHead><TableHead>Client</TableHead><TableHead>Saved</TableHead>{(writes || manages) && <TableHead className="pr-4"><span className="sr-only">Actions</span></TableHead>}</TableRow></TableHeader>
          <TableBody>
            {rows.map((c) => (
              <TableRow key={c.id}>
                <TableCell className="max-w-72 truncate py-3 pl-4 font-medium" title={c.company}>{c.company}</TableCell>
                <TableCell className="max-w-80"><span className="block truncate">{c.name}</span><span className="text-muted-foreground block truncate text-xs" title={c.email}>{c.email}</span></TableCell>
                <TableCell className="text-muted-foreground text-sm"><Ago at={c.at} /> by {c.by}</TableCell>
                {(writes || manages) && <TableCell className="pr-4">{actions(c)}</TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul className="divide-y rounded-lg border md:hidden">
        {rows.map((c) => (
          <li key={c.id} className="grid gap-3 p-4">
            <div className="min-w-0 text-sm [overflow-wrap:anywhere]"><p className="font-medium">{c.company}</p><p>{c.name}</p><p className="text-muted-foreground">{c.email}</p><p className="text-muted-foreground mt-1 text-xs">Saved <Ago at={c.at} /> by {c.by}</p></div>
            {(writes || manages) && <div className="flex justify-start">{actions(c)}</div>}
          </li>
        ))}
      </ul>
    </>
  )
}
