import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { ClientSearch } from "@/components/client-search"
import { AddClient, ClientList } from "@/components/clients"
import { SiteHeader } from "@/components/layout/site-header"
import { ListSkeleton } from "@/components/loading"
import { Pager } from "@/components/pager"
import { Switch, SwitchBody } from "@/components/switch"
import { pageUser } from "@/lib/auth"
import { clientsPath, MOST_TEXT } from "@/lib/clients"
import { findClients } from "@/lib/data"
import { PAGE_SIZE, pageNumber } from "@/lib/pages"
import { can } from "@/lib/permissions"

export const metadata: Metadata = { title: "Clients" }

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ page?: string | string[]; q?: string | string[] }> }) {
  const { page: asked, q } = await searchParams, page = pageNumber(asked)
  const text = (Array.isArray(q) ? q[0] : q ?? "").trim().slice(0, MOST_TEXT)
  // Signed in first: the search does not check that itself.
  const me = await pageUser()
  const { total, rows } = await findClients(text, (page - 1) * PAGE_SIZE)
  if (page > 1 && !rows.length) redirect(clientsPath(text))
  const manages = can(me, "manage_clients")
  return (
    <>
      <SiteHeader title="Clients">{manages && <AddClient />}</SiteHeader>
      <Switch><div className="grid flex-1 content-start gap-4 p-4 lg:p-6">
        <p className="text-muted-foreground text-sm">The app only emails proposals to these clients. A new client is saved when their first proposal is approved.</p>
        {(total > 0 || text) && <div className="flex flex-wrap items-center gap-x-4 gap-y-2"><ClientSearch text={text} />
          <p role="status" className="text-muted-foreground text-sm empty:hidden">{text && `${total} ${total === 1 ? "client" : "clients"} found`}</p></div>}
        <SwitchBody fallback={<ListSkeleton />}><ClientList searched={Boolean(text)} manages={manages} writes={can(me, "write_proposals")}
          rows={rows.map((c) => ({ id: c.id, name: c.client_name, company: c.company_name, email: c.email, by: c.by, at: c.saved_at }))} /></SwitchBody>
        <Pager page={page} total={total} path="/clients" keep={text ? { q: text } : {}} />
      </div></Switch>
    </>
  )
}
