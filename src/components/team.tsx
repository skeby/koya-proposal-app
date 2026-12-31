"use client"

import { CircleDashedIcon, ClockIcon, MailIcon, PencilIcon, PlusIcon, TriangleAlertIcon } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { addPerson, changeRole, sendNewLink } from "@/app/actions"
import { Ago } from "@/components/time"
import { useAction } from "@/components/use-action"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { PERMISSIONS } from "@/lib/permissions"
import { odd, refuse } from "@/lib/proposal/terms"
import type { Role, TeamMember } from "@/lib/types"

const NONE = "none"
const LINK_DAYS = 7
const firstName = (name: string) => name.split(" ")[0]

/** The role, with what it allows underneath, because the name alone does not say it. */
function RoleField({ id, value, roles, none, disabled, onChange }: { id: string; value: string; roles: Role[]; none?: string; disabled: boolean; onChange: (role: string) => void }) {
  const role = roles.find((r) => r.key === value)
  return (
    <div className="grid gap-2"><Label htmlFor={id}>Role</Label>
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger id={id} aria-describedby={`${id}-allows`}>{role?.name ?? (value === NONE ? "No access" : <span className="text-muted-foreground">Choose a role</span>)}</SelectTrigger>
        <SelectContent>{roles.map((r) => <SelectItem key={r.key} value={r.key}>{r.name}</SelectItem>)}{none && <SelectItem value={NONE}>No access</SelectItem>}</SelectContent>
      </Select>
      <div id={`${id}-allows`} className="text-muted-foreground text-xs empty:hidden">
        {role ? <ul className="list-disc space-y-0.5 pl-4">{PERMISSIONS.filter((p) => role.permissions.includes(p.key)).map((p) => <li key={p.key}>{p.label}</li>)}</ul> : value === NONE ? none : null}
      </div></div>
  )
}

const BLANK = { name: "", email: "", role: "" }

export function AddPerson({ roles }: { roles: Role[] }) {
  const { busy, error, run, clear } = useAction()
  const [open, setOpen] = useState(false)
  const [values, setValues] = useState(BLANK)
  const set = (some: Partial<typeof BLANK>) => { setValues((v) => ({ ...v, ...some })); clear() }
  const change = (next: boolean) => { if (busy) return; setOpen(next); clear(); if (!next) setValues(BLANK) }
  const typo = !refuse("client_email", values.email) && odd("client_email", values.email)
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger asChild><Button size="sm"><PlusIcon />Add person</Button></DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form noValidate className="grid gap-4" onSubmit={(e) => {
          e.preventDefault()
          run(() => addPerson(values), { quiet: true, then: ({ sent }) => {
            const name = values.name.trim()
            if (sent) toast.success(`Added ${name}. The email is on its way.`)
            else toast.error(`${name} was added, but the email did not go out. Choose Edit next to their name to send it again.`, { duration: 10_000 })
            setOpen(false); setValues(BLANK)
          } })
        }}>
          <DialogHeader><DialogTitle>Add a person</DialogTitle><DialogDescription>They get an email with a link to choose a password. It works for {LINK_DAYS} days.</DialogDescription></DialogHeader>
          <div className="grid gap-2"><Label htmlFor="add-name">Name</Label><Input id="add-name" autoComplete="off" maxLength={80} value={values.name} onChange={(e) => set({ name: e.target.value })} /></div>
          <div className="grid gap-2"><Label htmlFor="add-email">Email</Label><Input id="add-email" type="email" autoComplete="off" value={values.email} onChange={(e) => set({ email: e.target.value })} />
            {typo && <p className="text-warning text-xs">{typo}</p>}</div>
          <RoleField id="add-role" value={values.role} roles={roles} disabled={busy} onChange={(role) => set({ role })} />
          <p role="alert" className="text-destructive text-sm empty:hidden">{error}</p>
          <DialogFooter><Button type="submit" disabled={busy}>{busy && <Spinner />}Add person</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** The role in the list, and how far the invitation is for someone who has not joined yet. */
export function RoleState({ person: p, roles }: { person: TeamMember; roles: Role[] }) {
  const name = roles.find((r) => r.key === (p.invited_role ?? p.role))?.name
  if (!name) return <p className="text-muted-foreground">No access</p>
  if (!p.invited_role) return <p>{name}</p>
  const old = p.invited_at !== null && Date.now() - Date.parse(p.invited_at) > LINK_DAYS * 86_400_000
  const Icon = p.invited_at === null ? TriangleAlertIcon : old ? ClockIcon : CircleDashedIcon
  return (
    <div className="sm:text-right"><p>{name}</p>
      <p className="text-muted-foreground flex items-center gap-1 text-xs sm:justify-end" suppressHydrationWarning><Icon aria-hidden className={`size-3 shrink-0 ${p.invited_at === null || old ? "text-warning" : ""}`} />
        {p.invited_at === null ? "The email was not sent" : old ? "Not joined, and the link is too old" : <>Not joined yet, emailed <Ago at={p.invited_at} /></>}</p></div>
  )
}

/** Changes one person: their role, their access, or a new link. Never shown for the person who is signed in. */
export function EditPerson({ person: p, roles }: { person: TeamMember; roles: Role[] }) {
  const { busy, error, run, clear } = useAction()
  const now = p.invited_role ?? p.role, invited = p.invited_role !== null
  const [open, setOpen] = useState(false)
  const [role, setRole] = useState(now ?? NONE)
  const change = (next: boolean) => { if (busy) return; setOpen(next); clear(); setRole(now ?? NONE) }
  const to = role === NONE ? null : role
  const said = to === null ? (invited ? `Took back the invitation of ${p.full_name}` : `${p.full_name} has no access now`) : `${p.full_name} is ${roles.find((r) => r.key === to)?.name} now`
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger asChild><Button size="icon" variant="ghost" className="size-8" aria-label={`Edit ${p.full_name}`}><PencilIcon /></Button></DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form noValidate className="grid gap-4" onSubmit={(e) => {
          e.preventDefault()
          run(() => changeRole(p.id, now, to), { quiet: true, then: ({ short }) => {
            if (short) toast.warning(`${said}. There are not enough people left to approve every proposal. Look at the Approval flow page.`, { duration: 12_000 })
            else toast.success(said)
            setOpen(false)
          } })
        }}>
          <DialogHeader><DialogTitle className="leading-snug [overflow-wrap:anywhere]">{p.full_name}</DialogTitle><DialogDescription className="[overflow-wrap:anywhere]">{p.email}</DialogDescription></DialogHeader>
          <RoleField id={`role-${p.id}`} value={role} roles={roles} disabled={busy} onChange={(r) => { setRole(r); clear() }}
            none={invited ? "The link in their email stops working." : now === null ? "They cannot open anything." : "They cannot open anything from now on. Their proposals and their name in Activity stay. What waits for them goes to someone else who can approve it."} />
          {/* Only while nothing else is being changed, so it is clear what each button does. */}
          {now !== null && role === now && (
            <div className="grid justify-items-start gap-2 border-t pt-4">
              <p className="text-muted-foreground text-sm">{invited ? `${firstName(p.full_name)} has not joined yet. If you send a new email, the link in the old one stops working.` : `If ${firstName(p.full_name)} forgot the password, send a link to choose a new one.`}</p>
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => run(() => sendNewLink(p.id, now), { quiet: true, success: `Sent a link to ${p.email}`, then: () => setOpen(false) })}><MailIcon />{invited ? "Send the invitation again" : "Send a password link"}</Button>
            </div>
          )}
          <p role="alert" className="text-destructive text-sm empty:hidden">{error}</p>
          <DialogFooter><Button type="submit" variant={to === null && now !== null ? "destructive" : "default"} disabled={busy || to === now}>{busy && <Spinner />}{to === null && now !== null ? (invited ? "Take back the invitation" : "Take access away") : "Save"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
