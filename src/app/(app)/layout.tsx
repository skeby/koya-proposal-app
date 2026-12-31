import type { Metadata } from "next"
import { cookies } from "next/headers"
import { AppSidebar } from "@/components/layout/app-sidebar"
import { SidebarFrame } from "@/components/layout/sidebar-frame"
import { NoticesProvider } from "@/components/notices"
import { SidebarInset } from "@/components/ui/sidebar"
import { pageUser } from "@/lib/auth"
import { getPulse, waitingCount } from "@/lib/data"
import { pushKey } from "@/lib/push"

/** Lets people put the app on the Home Screen of a phone. An iPhone needs that before it allows push notifications. */
export const metadata: Metadata = { manifest: "/app.webmanifest", icons: { icon: "/icon.svg", apple: "/icon-180.png" } }

// The AI can take a while to write six sections, and may be retried twice.
export const maxDuration = 300

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await pageUser()
  const [waiting, pulse] = await Promise.all([waitingCount(), getPulse()])
  const open = (await cookies()).get("koya_sidebar")?.value !== "false"
  return (
    <NoticesProvider server={pulse} me={me.id} pushKey={pushKey()}><SidebarFrame remembered={open}>
      <a href="#content" className="bg-primary text-primary-foreground fixed top-2 left-2 z-50 -translate-y-16 rounded-md px-4 py-2 text-sm focus:translate-y-0">Skip to content</a>
      <AppSidebar me={me} waiting={waiting} />
      <SidebarInset className="min-w-0">
        <div id="content" tabIndex={-1} className="flex min-w-0 flex-1 flex-col outline-none">{children}</div>
      </SidebarInset>
    </SidebarFrame></NoticesProvider>
  )
}
