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

const UNKNOWN = "We cannot tell yet whether the email went out. Choose Finish sending: the client gets it only once."

/** Someone has to fix the settings first, so nobody is told to try again. */
const FIX = "The email was not sent. The approval is kept. Ask whoever runs the app to look at the email service."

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
          ? FIX
          : /quota/.test(error?.name ?? "")
            ? "The app has used up its emails for today, so nothing was sent. The approval is kept. Try again tomorrow."
          : status === 429
            ? "Too many emails are going out at once, so nothing was sent. The approval is kept. Try again in a minute."
            : "The email was not accepted, so nothing was sent. The approval is kept. Check the client's address."
      return { outcome: "rejected", message, raw }
    }
    return { outcome: "unknown", message: UNKNOWN, raw }
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error)
    if (raw.startsWith("The server setting")) return { outcome: "rejected", message: FIX, raw }
    return { outcome: "unknown", message: UNKNOWN, raw }
  }
}

/** Tells the person running the app that something failed. Never throws. */
export async function sendAlert(input: { company: string; step: string; message: string; detail: string; link: string }): Promise<string | null> {
  const to = process.env.ALERT_EMAIL?.trim()
  if (!to) return "ALERT_EMAIL is not set"
  try {
    const { error } = await within(10_000, "Resend", new Resend(env("RESEND_API_KEY")).emails.send({
      from: env("EMAIL_FROM"), to,
      subject: `Proposal app: ${input.step} failed for ${input.company}`.replace(/[\r\n]+/g, " "),
      text: `${input.message}\n\nStep: ${input.step}\nProposal: ${input.company}\n${input.detail ? `Technical reason: ${input.detail}\n` : ""}Open it: ${input.link}\n\nNothing that was saved is lost.`,
    }))
    return error ? `${error.name}: ${error.message}` : null
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

/** One short email to a colleague. Never throws: null means it was accepted, otherwise the reason. The key stops a second copy. */
export async function sendNotification(input: { id: number; to: string; title: string; body: string; link: string }): Promise<string | null> {
  try {
    const { error } = await within(10_000, "Resend", new Resend(env("RESEND_API_KEY")).emails.send({
      from: env("EMAIL_FROM"), to: input.to, subject: input.title.replace(/[\r\n]+/g, " ").slice(0, 200),
      text: `${input.title}\n\n${input.body}\n\nOpen it: ${input.link}\n\nYou get this because you use Koya Proposals. You can switch these emails off under My settings in the app.`,
    }, { idempotencyKey: `notification-${input.id}` }))
    return error ? `${error.name}: ${error.message}` : null
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}
