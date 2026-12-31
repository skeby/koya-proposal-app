import "server-only"
import { alertFailure } from "@/lib/delivery"
import { logError } from "@/lib/log"
import { formatDate } from "@/lib/proposal/document"
import { rpc } from "@/lib/supabase/admin"

let looked = 0

/**
 * Emails whoever runs the app if the daily check has not run for two days. A job that stopped cannot say so itself, so this
 * is asked after someone opens the dashboard, at most every ten minutes. The database makes sure that it is said once a day.
 */
export async function watchDailyCheck() {
  if (Date.now() - looked < 10 * 60_000) return
  looked = Date.now()
  try {
    const last = await rpc<string | null>("daily_check_missed", {})
    if (last) alertFailure({ id: null, company_name: "all proposals" }, null, "Daily check", `The daily check has not run since ${formatDate(last.slice(0, 10))}, so approvers are not reminded of proposals that wait. Look at the cron job in Vercel.`)
  } catch (error) {
    logError("daily_check.watch", error)
  }
}
