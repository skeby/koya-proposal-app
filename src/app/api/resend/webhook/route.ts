import { Resend } from "resend"
import { recordReport } from "@/lib/email/reports"

/**
 * Optional. The app asks Resend about its emails, so this is only for faster reports.
 * It stays off until RESEND_WEBHOOK_SECRET is set. The signature proves the sender is Resend.
 */
export async function POST(request: Request) {
  const webhookSecret = process.env.RESEND_WEBHOOK_SECRET?.trim()
  if (!webhookSecret?.startsWith("whsec_")) return Response.json({ error: "Not in use" }, { status: 404 })

  const payload = await request.text()
  const id = request.headers.get("svix-id") ?? ""
  let event: { type: string; data: Record<string, unknown> }
  try {
    event = new Resend(process.env.RESEND_API_KEY || "none").webhooks.verify({
      payload,
      headers: { id, timestamp: request.headers.get("svix-timestamp") ?? "", signature: request.headers.get("svix-signature") ?? "" },
      webhookSecret,
    }) as unknown as typeof event
  } catch {
    return Response.json({ error: "Bad signature" }, { status: 401 })
  }

  const detail = (event.data.bounce ?? event.data.failed ?? event.data.suppressed) as { message?: string; reason?: string } | undefined
  const result = await recordReport({
    emailId: String(event.data.email_id ?? ""), type: event.type.replace(/^email\./, ""), reportId: id,
    key: (event.data.tags as Record<string, string> | undefined)?.send_key, reason: detail?.message ?? detail?.reason,
  })
  return Response.json(result === "ignored" ? { ignored: true } : { ok: true })
}
