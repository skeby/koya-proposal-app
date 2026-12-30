import type { Metadata } from "next"
import { SiteHeader } from "@/components/layout/site-header"
import { NotificationSettings } from "@/components/notification-settings"
import { pageUser } from "@/lib/auth"
import { getNotifyEmail } from "@/lib/data"
import { can } from "@/lib/permissions"

export const metadata: Metadata = { title: "My settings" }

/** A person's own settings. What counts for everyone has its own page in the sidebar. Light and dark stay in the account menu, where they are one click away. */
export default async function SettingsPage() {
  const me = await pageUser()
  const email = await getNotifyEmail()
  // The same events as private.notify in the database.
  const about = [
    ...(can(me, "approve_proposals") ? ["you are asked to approve a proposal, or one has waited for you for more than a day"] : []),
    ...(can(me, "write_proposals") ? ["your proposal is approved or needs changes, or the client did not get the email"] : []),
  ]
  return (
    <>
      <SiteHeader title="My settings" />
      <div className="@container p-4 lg:p-6">
        <section id="notifications" aria-labelledby="notifications-title" className="grid scroll-mt-20 gap-x-8 gap-y-4 @4xl:grid-cols-[17rem_minmax(0,42rem)]">
          <div>
            <h2 id="notifications-title" className="font-semibold">Notifications</h2>
            <p className="text-muted-foreground mt-0.5 text-sm text-pretty">You hear when {about.join(", and when ")}.</p>
          </div>
          <NotificationSettings {...email} />
        </section>
      </div>
    </>
  )
}
