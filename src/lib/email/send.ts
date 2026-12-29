import "server-only"
import { Resend } from "resend"
import { env } from "@/lib/env"
import { within } from "@/lib/within"
import type { ClientEmail } from "./render"

export type SendResult =
  | { outcome: "sent"; id: string }
  /** Resend said no. Nothing went out. */
  | { outcome: "rejected"; message: string; raw: string }
  /** No clear answer. It may have gone out, so a retry must reuse the same key. */
  | { outcome: "unknown"; message: string; raw: string }

const UNKNOWN = "Resend did not confirm whether the email went out. Retrying is safe: the client gets it once at most."

export async function sendClientEmail(email: ClientEmail, pdf: Buffer, key: string): Promise<SendResult> {
  try {
    const resend = new Resend(env("RESEND_API_KEY"))
    const { data, error } = await within(20_000, "Resend", resend.emails.send(
      {
        from: email.from, to: email.to, replyTo: email.replyTo, subject: email.subject,
        text: email.text, html: email.html,
        attachments: [{ filename: email.attachment, content: pdf }],
        // Comes back in Resend's delivery reports, so a report can be matched to this send.
        tags: [{ name: "send_key", value: key }],
      },
      { idempotencyKey: key }
    ))
    if (data?.id) return { outcome: "sent", id: data.id }
    const status = (error as { statusCode?: number | null } | null)?.statusCode ?? null
    const raw = `${error?.name ?? "no answer"} (${status ?? "no status"}): ${error?.message ?? ""}`
    if (status && status >= 400 && status < 500 && status !== 408 && status !== 409) {
      const message =
        status === 401 || status === 403
          ? "Resend rejected the app's key or sending address, so nothing was sent. Whoever runs the app needs to check it."
          : /quota/.test(error?.name ?? "")
            ? "Resend's limit for today or this month is used up, so nothing was sent. Try again tomorrow, or ask whoever runs the app."
          : status === 429
            ? "Resend is limiting how fast we send. Nothing was sent. Try again in a minute."
            : `Resend refused the email, so nothing was sent: ${error?.message ?? "no reason given"}`
      return { outcome: "rejected", message, raw }
    }
    return { outcome: "unknown", message: UNKNOWN, raw }
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error)
    if (raw.startsWith("The server setting")) return { outcome: "rejected", message: `${raw} Nothing was sent.`, raw }
    return { outcome: "unknown", message: UNKNOWN, raw }
  }
}

/** Tells the person running the app that something failed. Never throws. */
export async function sendAlert(input: { company: string; step: string; message: string; link: string }): Promise<string | null> {
  const to = process.env.ALERT_EMAIL?.trim()
  if (!to) return "ALERT_EMAIL is not set"
  try {
    const { error } = await within(10_000, "Resend", new Resend(env("RESEND_API_KEY")).emails.send({
      from: env("EMAIL_FROM"), to,
      subject: `Proposal app: ${input.step} failed for ${input.company}`.replace(/[\r\n]+/g, " "),
      text: `${input.message}\n\nStep: ${input.step}\nProposal: ${input.company}\nOpen it: ${input.link}\n\nThe proposal is saved and can be retried from that page.`,
    }))
    return error ? `${error.name}: ${error.message}` : null
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}
