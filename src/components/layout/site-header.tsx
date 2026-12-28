import { Separator } from "@/components/ui/separator"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { ThemeToggle } from "./theme-toggle"

/** The dashboard-01 navbar: sidebar toggle, title, status, then the page's main action. */
export function SiteHeader({ title, status, children }: { title: string; status?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="bg-background sticky top-0 z-20 flex h-(--header-height) shrink-0 items-center border-b md:rounded-t-xl">
      <div className="flex w-full min-w-0 items-center gap-2 px-4 lg:px-6">
        <SidebarTrigger className="-ml-1" />
        <Separator orientation="vertical" className="mr-1 data-[orientation=vertical]:h-4" />
        <h1 className="min-w-0 truncate text-base font-medium">{title}</h1>
        {status}
        <div className="ml-auto flex shrink-0 items-center gap-2">{children}<ThemeToggle /></div>
      </div>
    </header>
  )
}
