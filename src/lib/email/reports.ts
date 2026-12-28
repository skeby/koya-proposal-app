import "server-only"
import { Resend } from "resend"
import { alertFailure } from "@/lib/delivery"
import { env } from "@/lib/env"
import { adminClient, rpc } from "@/lib/supabase/admin"

/**
 * What happened to an email after Resend accepted it. The app asks Resend, and a
 * webhook can also tell it. Both end in recordReport, so they behave the same.
 */
const KEEP = new Set(["delivered", "bounced", "failed", "complained", "suppressed", "delivery_delayed"])
const BAD = new Set(["bounced", "failed", "suppressed"])

type Report = { emailId: string; type: string; reportId: string; key?: string | null; reason?: string | null }

/** Saves a report once, and alerts the person running the app if the client did not get the email. */
export async function recordReport({ emailId, type, reportId, key = null, reason = null }: Report): Promise<"recorded" | "repeat" | "ignored"> {
  if (!KEEP.has(type) || !emailId) return "ignored"
  const result = await rpc<"unknown" | "repeat" | "recorded">("record_email_event", {
    p_resend_id: emailId, p_key: key, p_type: type, p_webhook_id: reportId, p_reason: reason,
  })
  // Alerts and other apps on the same Resend account are not ours to record.
  if (result === "unknown") return "ignored"
  if (result === "recorded" && BAD.has(type)) {
    const { data } = await adminClient().from("deliveries").select("proposal_id").eq("resend_id", emailId).maybeSingle()
    const found = data && (await adminClient().from("proposals").select("id,company_name").eq("id", data.proposal_id).maybeSingle()).data
    if (found) alertFailure(found, null, "Email delivery", `The client did not get the email. ${reason ?? ""}`.trim())
  }
  return result
}

export type DeliveryCheck = "settled" | "waiting" | "no_access" | "failed"

/** Asks Resend about one email. Never throws: a failed look-up must not break the page. */
export async function askResend(emailId: string): Promise<DeliveryCheck> {
  try {
    const resend = new Resend(env("RESEND_API_KEY"))
    const answer = await Promise.race([
      resend.emails.get(emailId),
      new Promise<never>((_, no) => setTimeout(() => no(new Error("Resend took longer than 5 seconds")), 5000)),
    ])
    if (answer.error) {
      if (answer.error.name === "restricted_api_key") return "no_access"
      throw new Error(`${answer.error.name}: ${answer.error.message}`)
    }
    const seen = answer.data.last_event
    // Opened and clicked can only follow a delivery.
    const type = seen === "opened" || seen === "clicked" ? "delivered" : seen
    const saved = await recordReport({ emailId, type, reportId: `check-${emailId}-${type}` })
    return saved === "ignored" || type === "delivery_delayed" ? "waiting" : "settled"
  } catch (error) {
    console.error("[delivery check]", error)
    return "failed"
  }
}

let lastSweep = 0

/** Checks a few recent emails that are not confirmed yet, at most once a minute. Runs after the page has loaded. */
export async function checkRecentEmails() {
  if (Date.now() - lastSweep < 60_000) return
  lastSweep = Date.now()
  try {
    const { data, error } = await adminClient().from("deliveries").select("resend_id")
      .eq("outcome", "sent").is("delivered_at", null).gt("sent_at", new Date(Date.now() - 3 * 86_400_000).toISOString())
      .order("sent_at", { ascending: false }).limit(5)
    if (error) throw new Error(error.message)
    for (const row of data as { resend_id: string | null }[]) {
      if (row.resend_id && (await askResend(row.resend_id)) === "no_access") return
    }
  } catch (error) {
    console.error("[delivery sweep]", error)
  }
}
