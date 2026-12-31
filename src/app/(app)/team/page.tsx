import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { CheckIcon, UsersIcon } from "lucide-react"
import { SiteHeader } from "@/components/layout/site-header"
import { ListSkeleton } from "@/components/loading"
import { Pager } from "@/components/pager"
import { SearchBox } from "@/components/search-box"
import { Switch, SwitchBody } from "@/components/switch"
import { AddPerson, EditPerson, RoleState } from "@/components/team"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { pageUser } from "@/lib/auth"
import { getRoles, getTeam } from "@/lib/data"
import { pageNumber, pathWith, searchText, TEAM_PAGE_SIZE } from "@/lib/pages"
import { can, PERMISSIONS } from "@/lib/permissions"

export const metadata: Metadata = { title: "Team" }

/** Who has which role, and what each role allows. Read from the same table the database checks. */
export default async function TeamPage({ searchParams }: { searchParams: Promise<{ page?: string | string[]; q?: string | string[] }> }) {
  const { page: asked, q } = await searchParams, page = pageNumber(asked), text = searchText(q)
  const me = await pageUser()
  if (!can(me, "see_team")) redirect("/dashboard")
  const [team, roles] = await Promise.all([getTeam(text, page), getRoles()])
  if (page > 1 && !team.rows.length) redirect(pathWith("/team", { q: text }))
  const manages = can(me, "manage_team")
  return (
    <>
      <SiteHeader title="Team">{manages && <AddPerson roles={roles} />}</SiteHeader>
      <div className="grid flex-1 content-start gap-12 p-4 lg:p-6">
        <section aria-labelledby="people" className="grid gap-4">
          <h2 id="people" className="font-semibold">People</h2>
          <Switch><div className="flex flex-wrap items-center gap-x-4 gap-y-2"><SearchBox text={text} path="/team" label="Search the team" placeholder="Search by name, email or role" />
            <p role="status" className="text-muted-foreground text-sm empty:hidden">{text && `${team.total} ${team.total === 1 ? "person" : "people"} found`}</p></div>
          <SwitchBody fallback={<ListSkeleton />}>{!team.rows.length ? (
            <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><UsersIcon /></EmptyMedia><EmptyTitle>Nobody matches</EmptyTitle><EmptyDescription>Try part of the name, the address or the role.</EmptyDescription></EmptyHeader></Empty>
          ) : <ul className="divide-y rounded-lg border text-sm">
            {team.rows.map((p) => (
              <li key={p.id} className="flex items-center gap-2 px-4 py-3">
                <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-6 gap-y-1"><div className="min-w-0 [overflow-wrap:anywhere]"><p className="font-medium">{p.full_name}{p.id === me.id && <span className="text-muted-foreground font-normal"> (you)</span>}</p><p className="text-muted-foreground text-xs">{p.email}</p></div>
                  <RoleState person={p} roles={roles} /></div>
                {/* The new key gives the box the role as it is now after a change. */}
                {manages && (p.id === me.id ? <span aria-hidden className="size-8 shrink-0" /> : <EditPerson key={`${p.role} ${p.invited_role}`} person={p} roles={roles} />)}
              </li>
            ))}
          </ul>}</SwitchBody>
          <Pager page={page} total={team.total} size={TEAM_PAGE_SIZE} path="/team" keep={text ? { q: text } : {}} /></Switch>
        </section>
        <section aria-labelledby="roles" className="grid gap-4">
          <div><h2 id="roles" className="font-semibold">What each role can do</h2>
            <p className="text-muted-foreground text-sm">Nobody can approve their own proposal, whatever their role. Everyone can see the clients.</p></div>
          <div className="hidden overflow-hidden rounded-lg border md:block">
            <Table>
              <TableHeader className="bg-muted/50"><TableRow><TableHead className="pl-4">Permission</TableHead>{roles.map((r) => <TableHead key={r.key} className="text-center">{r.name}</TableHead>)}</TableRow></TableHeader>
              <TableBody>
                {PERMISSIONS.map((p) => (
                  <TableRow key={p.key}>
                    <TableCell className="py-3 pl-4">{p.label}</TableCell>
                    {roles.map((r) => <TableCell key={r.key} className="text-center">{r.permissions.includes(p.key) ? <CheckIcon role="img" aria-label="Yes" className="mx-auto size-4" /> : <span className="sr-only">No</span>}</TableCell>)}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <ul className="divide-y rounded-lg border text-sm md:hidden">
            {roles.map((r) => (
              <li key={r.key} className="grid gap-1.5 px-4 py-3"><p className="font-medium">{r.name}</p>
                <ul className="text-muted-foreground list-disc space-y-0.5 pl-4">{PERMISSIONS.filter((p) => r.permissions.includes(p.key)).map((p) => <li key={p.key}>{p.label}</li>)}</ul></li>
            ))}
          </ul>
        </section>
      </div>
    </>
  )
}
