import type { Metadata } from "next"
import { redirect } from "next/navigation"
import Loading from "@/app/(app)/loading"
import { AddClient, ClientList } from "@/components/clients"
import { SiteHeader } from "@/components/layout/site-header"
import { Pager } from "@/components/pager"
import { Switch, SwitchBody } from "@/components/switch"
import { pageUser } from "@/lib/auth"
import { getClients, people } from "@/lib/data"
import { PAGE_SIZE, pageNumber } from "@/lib/pages"
import { can } from "@/lib/permissions"

export const metadata: Metadata = { title: "Clients" }

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const page = pageNumber((await searchParams).page)
  const [me, clients, names] = await Promise.all([pageUser(), getClients(), people()])
  const rows = clients.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  if (page > 1 && !rows.length) redirect("/clients")
  const manages = can(me, "manage_clients")
  return (
    <>
      <SiteHeader title="Clients">{manages && <AddClient />}</SiteHeader>
      <Switch><div className="grid flex-1 content-start gap-4 p-4 lg:p-6">
        <p className="text-muted-foreground text-sm">The app only emails proposals to these clients. A new client is saved when their first proposal is approved.</p>
        <SwitchBody fallback={<Loading />}><ClientList manages={manages} writes={can(me, "write_proposals")}
          rows={rows.map((c) => ({ id: c.id, name: c.client_name, company: c.company_name, email: c.email, by: names[c.saved_by]?.full_name ?? "someone", at: c.saved_at }))} /></SwitchBody>
        <Pager page={page} total={clients.length} path="/clients" />
      </div></Switch>
    </>
  )
}
