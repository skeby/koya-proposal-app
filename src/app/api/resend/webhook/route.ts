import { Resend } from "resend"
import { alertFailure } from "@/lib/delivery"
import { env } from "@/lib/env"
import { adminClient, rpc } from "@/lib/supabase/admin"

const KEEP = new Set(["delivered", "bounced", "failed", "complained", "suppressed", "delivery_delayed"])
const BAD = new Set(["bounced", "failed", "suppressed"])

/** Resend tells us here what happened after it accepted an email. The signature proves it is Resend. */
export async function POST(request: Request) {
  const payload = await request.text()
  const id = request.headers.get("svix-id") ?? ""
  let event: { type: string; data: Record<string, unknown> }
  try {
    event = new Resend(env("RESEND_API_KEY")).webhooks.verify({
      payload,
      headers: { id, timestamp: request.headers.get("svix-timestamp") ?? "", signature: request.headers.get("svix-signature") ?? "" },
      webhookSecret: env("RESEND_WEBHOOK_SECRET"),
    }) as unknown as typeof event
  } catch {
    return Response.json({ error: "Bad signature" }, { status: 401 })
  }

  const type = event.type.replace(/^email\./, "")
  const emailId = String(event.data.email_id ?? "")
  if (!KEEP.has(type) || !emailId) return Response.json({ ignored: true })

  const detail = (event.data.bounce ?? event.data.failed ?? event.data.suppressed) as { message?: string; reason?: string } | undefined
  const reason = detail?.message ?? detail?.reason ?? null
  const result = await rpc<"unknown" | "repeat" | "recorded">("record_email_event", { p_resend_id: emailId, p_type: type, p_webhook_id: id, p_reason: reason })
  if (result === "unknown") {
    // Alerts and other apps on the same Resend account also arrive here. Only ask for a
    // repeat while the email is new, in case it is ours and its record is still being saved.
    const age = Date.now() - Date.parse(String(event.data.created_at ?? ""))
    return age < 10 * 60_000 ? Response.json({ error: "Not on record yet" }, { status: 409 }) : Response.json({ ignored: true })
  }
  if (result === "recorded" && BAD.has(type)) {
    const { data } = await adminClient().from("deliveries").select("proposal_id").eq("resend_id", emailId).maybeSingle()
    const found = data && (await adminClient().from("proposals").select("id,company_name").eq("id", data.proposal_id).maybeSingle()).data
    if (found) alertFailure(found, null, "Email delivery", `The client did not get the email. ${reason ?? ""}`.trim())
  }
  return Response.json({ ok: true })
}
