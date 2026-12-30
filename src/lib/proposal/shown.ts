import type { Delivery } from "@/lib/types"

/** What the Email page shows of a delivery. Everything that is passed to a browser can be read there, so technical reasons, ids and keys stay on the server. */
export type ShownDelivery = Pick<Delivery, "id" | "outcome" | "error" | "to_email" | "sent_at" | "delivered_at" | "complained_at" | "first_attempt_at" | "link_enabled"> & {
  pdf: "ready" | "failed" | "none"
  /** Whether the email service can be asked about it. */
  traceable: boolean
}
export const shownOf = (d: Delivery): ShownDelivery => ({
  id: d.id, outcome: d.outcome, error: d.error, to_email: d.to_email, sent_at: d.sent_at, delivered_at: d.delivered_at, complained_at: d.complained_at,
  first_attempt_at: d.first_attempt_at, link_enabled: d.link_enabled, pdf: d.pdf_path ? "ready" : d.pdf_error ? "failed" : "none", traceable: Boolean(d.resend_id),
})
