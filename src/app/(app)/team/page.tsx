import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { CheckIcon } from "lucide-react"
import { SiteHeader } from "@/components/layout/site-header"
import { ListSkeleton } from "@/components/loading"
import { Pager } from "@/components/pager"
import { Switch, SwitchBody } from "@/components/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { pageUser } from "@/lib/auth"
import { getRoles, getTeam } from "@/lib/data"
import { pageNumber } from "@/lib/pages"
import { can, PERMISSIONS } from "@/lib/permissions"

export const metadata: Metadata = { title: "Team" }

/** Who has which role, and what each role allows. Read from the same table the database checks. */
export default async function TeamPage({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const page = pageNumber((await searchParams).page)
  const me = await pageUser()
  if (!can(me, "see_team")) redirect("/dashboard")
  const [team, roles] = await Promise.all([getTeam(page), getRoles()])
  if (!team) redirect("/team")
  const roleOf = (key: string | null) => roles.find((r) => r.key === key)
  return (
    <>
      <SiteHeader title="Team" />
      <div className="grid flex-1 content-start gap-12 p-4 lg:p-6">
        <section aria-labelledby="people" className="grid gap-4">
          <h2 id="people" className="font-semibold">People</h2>
          <Switch><SwitchBody fallback={<ListSkeleton />}><ul className="divide-y rounded-lg border text-sm">
            {team.rows.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-3">
                <div className="min-w-0 [overflow-wrap:anywhere]"><p className="font-medium">{p.full_name}{p.id === me.id && <span className="text-muted-foreground font-normal"> (you)</span>}</p><p className="text-muted-foreground text-xs">{p.email}</p></div>
                <p className={roleOf(p.role) ? "" : "text-muted-foreground"}>{roleOf(p.role)?.name ?? "No role, so no access"}</p>
              </li>
            ))}
          </ul></SwitchBody>
          <Pager page={page} total={team.total} path="/team" /></Switch>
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
