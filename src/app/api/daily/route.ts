import { timingSafeEqual } from "node:crypto"
import { alertFailure } from "@/lib/delivery"
import { emailNotifications } from "@/lib/notify"
import { rpc } from "@/lib/supabase/admin"

export const maxDuration = 60

/** Vercel sends the secret with each scheduled call. Without a secret set, nobody can start the check. */
function allowed(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret || secret.length < 16) return false
  const given = Buffer.from(request.headers.get("authorization") ?? ""), wanted = Buffer.from(`Bearer ${secret}`)
  return given.length === wanted.length && timingSafeEqual(given, wanted)
}

/** Once a day, from vercel.json: reminds approvers of what has waited for more than a day. Reading the database also keeps the free plan from pausing it. */
export async function GET(request: Request) {
  if (!allowed(request)) return Response.json({ error: "Not allowed" }, { status: 401 })
  try {
    const check = () => rpc<{ waiting: { id: string; company: string }[]; reminded: boolean; tell: string[] }>("daily_check", {})
    // It changes many rows at once, so it can lose against someone who decides at that moment. Nothing is saved then, and a second try is enough.
    const { waiting, reminded, tell } = await check().catch(check)
    let emails = 0
    for (const id of tell) emails += await emailNotifications(id)
    return Response.json({ waiting: waiting.length, reminded, emails })
  } catch (error) {
    alertFailure({ id: null, company_name: "all proposals" }, null, "Daily check", "The daily check did not finish. Proposals that are waiting were not followed up today.", String(error))
    return Response.json({ error: "Failed" }, { status: 500 })
  }
}
