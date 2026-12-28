import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { SiteHeader } from "@/components/layout/site-header"
import { Drills, Recipients } from "@/components/settings"
import { pageUser } from "@/lib/auth"
import { getDrills, getRecipients, people } from "@/lib/data"

export const metadata: Metadata = { title: "Settings" }

export default async function SettingsPage() {
  const me = await pageUser()
  if (me.role !== "approver") redirect("/dashboard")
  const [recipients, drills, names] = await Promise.all([getRecipients(), getDrills(), people()])
  return (
    <>
      <SiteHeader title="Settings" />
      <div className="grid flex-1 content-start items-start gap-12 p-4 lg:p-6 xl:grid-cols-2">
        <Recipients items={recipients.map((r) => ({ email: r.email, by: names[r.added_by]?.full_name ?? "someone", at: r.added_at }))} />
        <Drills on={drills} />
      </div>
    </>
  )
}
