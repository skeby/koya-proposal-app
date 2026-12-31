import "server-only"
import { Resend } from "resend"
import { env } from "@/lib/env"
import { log, logError } from "@/lib/log"
import { within } from "@/lib/within"
import { letterPage, letterText, type Letter } from "./layout"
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

const line = (s: string) => s.replace(/[\r\n]+/g, " ")

/** One email from the app to someone who works with it. Never throws: null means it was accepted, otherwise the reason. The key stops a second copy. */
async function sendLetter(kind: "alert" | "invitation" | "password_link" | "notification", to: string, subject: string, letter: Letter, key?: string): Promise<string | null> {
  const started = Date.now()
  const failed = (reason: string) => { logError("email.failed", reason, { kind, ms: Date.now() - started }); return reason }
  try {
    const { data, error } = await within(10_000, "Resend", new Resend(env("RESEND_API_KEY")).emails.send(
      { from: env("EMAIL_FROM"), to, subject: line(subject).slice(0, 200), text: letterText(letter), html: letterPage(letter) },
      key ? { idempotencyKey: key } : undefined
    ))
    if (error) return failed(`${error.name}: ${error.message}`)
    log("info", "email.sent", { kind, resend: data?.id, ms: Date.now() - started })
    return null
  } catch (error) {
    return failed(error instanceof Error ? error.message : String(error))
  }
}

/** Tells the person running the app that something failed. */
export async function sendAlert(input: { company: string; step: string; message: string; detail: string; link: string }): Promise<string | null> {
  const to = process.env.ALERT_EMAIL?.trim()
  if (!to) return "ALERT_EMAIL is not set"
  const title = `${input.step} failed for ${input.company}`
  return sendLetter("alert", to, `Proposal app: ${title}`, {
    title, status: { text: "Failed", tone: "bad" }, paragraphs: [input.message], reason: input.detail,
    button: { label: "Open Activity", link: input.link }, footer: "Nothing that was saved is lost.",
  })
}

/** The link to choose a password, for someone who was added or who forgot theirs. */
export async function sendLink(input: { to: string; name: string; by: string; role: string; invited: boolean; link: string; key: string }): Promise<string | null> {
  const hello = `Hi ${line(input.name)},`, button = { label: "Choose a password", link: input.link }
  const invited = `${line(input.by)} added you to Koya Proposals`
  return input.invited
    ? sendLetter("invitation", input.to, invited, {
        title: invited, paragraphs: [hello, `You were added as ${input.role}. Koya Proposals is where the team writes, approves and sends client proposals. Choose a password to start.`],
        button, note: "The link works once, within 7 days.", footer: "If you did not expect this, you can ignore it.",
      }, `link-${input.key}`)
    : sendLetter("password_link", input.to, "Choose a new password for Koya Proposals", {
        title: "Choose a new password", paragraphs: [hello, "Use the button to choose a new password for Koya Proposals. Until then, your old password goes on working."],
        button, note: "The link works once, within 24 hours.", footer: "If you did not ask for this, you can ignore it.",
      }, `link-${input.key}`)
}

/** One short email to a colleague about a proposal. */
export const sendNotification = (id: number, to: string, letter: Omit<Letter, "footer">) =>
  sendLetter("notification", to, letter.title, { ...letter, footer: "You get this because you use Koya Proposals. You can switch these emails off under My settings in the app." }, `notification-${id}`)
