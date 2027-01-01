import { Bell } from "@/components/notices"
import { Separator } from "@/components/ui/separator"
import { SidebarTrigger } from "@/components/ui/sidebar"

/** The dashboard-01 navbar: sidebar toggle, title, status, the page's main action, then the bell. On phones the action gets its own row. */
export function SiteHeader({ title, status, extra, children }: { title: React.ReactNode; status?: React.ReactNode; /** A small action at the far right, after the page's main action. */ extra?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="bg-background sticky top-0 z-20 flex min-h-(--header-height) shrink-0 items-center border-b md:rounded-t-xl">
      <div className="flex w-full min-w-0 flex-wrap items-center gap-2 px-4 py-2 sm:flex-nowrap sm:py-0 lg:px-6">
        <SidebarTrigger className="-ml-1" />
        <Separator orientation="vertical" className="mr-1 data-[orientation=vertical]:h-4" />
        <h1 className="min-w-0 flex-1 truncate text-base font-medium sm:flex-none">{title}</h1>
        {status}
        <div className="order-last flex w-full items-center gap-2 max-sm:empty:hidden max-sm:flex-wrap max-sm:has-[#page-action:only-child]:hidden sm:order-none sm:ml-auto sm:w-auto sm:shrink-0">{children}</div>
        {extra}
        <Bell />
      </div>
    </header>
  )
}
