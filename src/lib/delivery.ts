import "server-only"
import { after } from "next/server"
import { appUrl, env } from "@/lib/env"
import { getApprovals, getDelivery, getProposal, ownerEmail } from "@/lib/data"
import { emailFingerprint, renderClientEmail, type ClientEmail } from "@/lib/email/render"
import { postAlert } from "@/lib/alert-channel"
import { sendAlert, sendClientEmail } from "@/lib/email/send"
import { AppError } from "@/lib/errors"
import { log, logError, short } from "@/lib/log"
import { buildDocument } from "@/lib/proposal/document"
import { adminClient, rpc } from "@/lib/supabase/admin"
import { within } from "@/lib/within"
import type { Approval, Content, Delivery, Proposal } from "@/lib/types"

export const clientLink = (token: string) => `${appUrl()}/p/${token}`

/** When each step of each proposal last sent an alert. */
const alerted = new Map<string, number>()

/**
 * Tells whoever runs the app, by email and in the team's channel if one is set, after the response has gone out.
 * If neither gets through, Activity says so. Someone pressing Retry again and again sends one alert in ten minutes,
 * because alerts and client emails share Resend's daily limit. Every failure is still in Activity.
 */
export function alertFailure(about: { id: string | null; company_name: string }, actor: string | null, step: string, message: string, raw = "") {
  const key = `${about.id} ${step}`, now = Date.now()
  if (now - (alerted.get(key) ?? 0) < 10 * 60_000) return
  alerted.set(key, now)
  after(async () => {
    const alert = { company: about.company_name, step, message, detail: raw.slice(0, 500), link: about.id ? `${appUrl()}/proposals/${about.id}/activity` : `${appUrl()}/activity?show=failures` }
    const [email, channel] = await Promise.all([sendAlert(alert), postAlert(alert)])
    if (channel === null) log("info", "alert.posted", { id: short(about.id), step })
    const missed = [email && `email: ${email}`, channel && process.env.ALERT_WEBHOOK_URL && `channel: ${channel}`].filter(Boolean)
    if (!missed.length) return
    const nobody = email !== null && channel !== null
    if (nobody) alerted.delete(key)
    await rpc("log_note", {
      p_id: about.id, p_actor: actor, p_type: "alert.failed", p_summary: nobody ? "The alert about this failure could not be sent" : `The alert about this failure went out, but not ${email ? "by email" : "to the channel"}`,
      p_detail: { step: "alert", raw: missed.join("; ").slice(0, 500) }, p_level: "error",
    }).catch((e) => logError("activity.note", e))
  })
}

/**
 * For the steps around approval and sending. A refusal, such as "already approved", is passed on as it is.
 * Anything unexpected is logged with its reason, whoever runs the app is told, and the person can try again.
 */
export async function guarded<T>(proposal: Pick<Proposal, "id" | "company_name">, actor: string, name: "Approval" | "Email", failed: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    if (error instanceof AppError) throw error
    const raw = error instanceof Error ? error.message : String(error)
    await rpc("log_note", {
      p_id: proposal.id, p_actor: actor, p_type: `${name.toLowerCase()}.error`, p_summary: failed,
      p_detail: { step: name.toLowerCase(), raw: raw.slice(0, 500) }, p_level: "error",
    }).catch((e) => logError("activity.note", e))
    alertFailure(proposal, actor, name, failed, raw)
    throw new AppError(failed)
  }
}

/** Draws the approved version as a PDF and stores it. Safe to repeat. */
export async function createPdf(proposal: Proposal, approval: Approval, delivery: Delivery, actor: string): Promise<string | null> {
  const started = Date.now()
  try {
    if (await rpc<boolean>("take_drill", { p_step: "pdf" })) throw new Error("failure drill")
    const { renderPdf } = await import("@/lib/pdf/render")
    const pdf = await renderPdf(buildDocument(approval.content))
    const path = `${proposal.id}/${delivery.id}.pdf`
    const { error } = await adminClient().storage.from("proposal-pdfs")
      .upload(path, pdf, { contentType: "application/pdf", upsert: true })
    if (error) throw new Error(`storage: ${error.message}`)
    log("info", "pdf.created", { id: short(proposal.id), kilobytes: Math.round(pdf.length / 1024), ms: Date.now() - started })
    await rpc("set_pdf", { p_delivery: delivery.id, p_actor: actor, p_path: path, p_error: null })
    return null
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error)
    logError("pdf.failed", raw, { id: short(proposal.id), ms: Date.now() - started })
    // If this cannot be saved either, the Email page still says that the PDF is not ready.
    await rpc("set_pdf", { p_delivery: delivery.id, p_actor: actor, p_path: null, p_error: raw }).catch((e) => logError("activity.pdf", e))
    const message = "The PDF could not be created, so the proposal cannot be sent yet. The approval is kept. Try the PDF again."
    alertFailure(proposal, actor, "PDF", message, raw)
    return message
  }
}

/** The client email for the approved version, or for the current text before approval. */
export async function buildClientEmail(proposal: Proposal, content: Content, token: string | null): Promise<ClientEmail> {
  return renderClientEmail({
    content,
    link: token ? clientLink(token) : `${appUrl()}/p/private-link-made-on-approval`,
    from: process.env.EMAIL_FROM?.trim() || "EMAIL_FROM is not set",
    // One shared mailbox if set, otherwise the salesperson's own address.
    replyTo: process.env.REPLY_TO?.trim() || await ownerEmail(proposal.owner_id),
  })
}

/** Sends the approved proposal, once. Every refusal and failure is saved with its reason. */
export async function sendProposal(actor: string, proposalId: string, deliveryId: string, seen: string): Promise<void> {
  const proposal = await getProposal(proposalId)
  const [delivery, approvals] = await Promise.all([getDelivery(proposalId), getApprovals(proposalId)])
  const approval = approvals.find((a) => a.id === delivery?.approval_id)

  // The preview check only applies once there is an approved email to compare with.
  let email: ClientEmail | null = null
  if (delivery && approval) {
    env("EMAIL_FROM")
    email = await buildClientEmail(proposal, approval.content, delivery.token)
    if (email.missing.length) throw new AppError(`The email is missing: ${email.missing.join(", ")}. It was not sent.`)
    if (emailFingerprint(email, delivery.pdf_path) !== seen) {
      await rpc("log_note", {
        p_id: proposalId, p_actor: actor, p_type: "email.refused", p_summary: "Not sent: the email changed after the preview was opened",
        p_detail: { step: "checks", code: "preview" }, p_level: "error",
      })
      throw new AppError("The email changed since you opened the preview, so it was not sent. Check the new preview, then send.")
    }
  }

  const start = await guarded(proposal, actor, "Email", "The send could not be started, so nothing went out. Try again.", () =>
    rpc<{ ok: boolean; message?: string; key?: string }>("begin_send", { p_actor: actor, p_id: proposalId, p_delivery: deliveryId }))
  if (!start.ok || !email || !delivery?.pdf_path) throw new AppError(start.message ?? "This proposal cannot be sent yet.")

  const finish = (outcome: string, id: string | null, message: string | null, raw: string | null) =>
    rpc("finish_send", { p_actor: actor, p_delivery: delivery.id, p_outcome: outcome, p_resend_id: id, p_error: message, p_raw: raw })
  const failed = async (outcome: "rejected" | "unknown", message: string, raw: string): Promise<never> => {
    logError("email.failed", raw, { id: short(proposal.id), to: "client", outcome })
    // If this cannot be saved either, the "unknown" record stays and a retry is still safe.
    await finish(outcome, null, message, raw).catch((e) => logError("activity.finish_send", e))
    alertFailure(proposal, actor, "Email", message, raw)
    throw new AppError(message)
  }

  // With this and the wait for Resend, one attempt ends well within the 45 seconds that block a second one.
  const file = await within(15_000, "Reading the PDF", adminClient().storage.from("proposal-pdfs").download(delivery.pdf_path)).catch((error: Error) => ({ data: null, error }))
  if (file.error || !file.data) {
    return failed("rejected", "The saved PDF could not be opened, so nothing was sent. Create the PDF again, then retry.", file.error?.message ?? "no file")
  }
  if (await rpc<boolean>("take_drill", { p_step: "email" })) {
    return failed("rejected", "The email was refused (failure drill), so nothing was sent. The approval is kept. Try again when you are ready.", "failure drill")
  }

  const result = await sendClientEmail(email, Buffer.from(await file.data.arrayBuffer()), start.key!)
  if (result.outcome !== "sent") return failed(result.outcome, result.message, result.raw)
  log("info", "email.sent", { id: short(proposal.id), to: "client", resend: result.id })

  try {
    if (await rpc<boolean>("take_drill", { p_step: "logging" })) throw new Error("failure drill")
    await finish("sent", result.id, null, null)
  } catch (error) {
    // The "unknown" record written before sending is still there, so the page shows an
    // unfinished send, and a retry with the same key logs it without a second email.
    logError("activity.finish_send", error, { id: short(proposal.id) })
    const message = "The email went out, but saving the record failed. Wait a minute, then choose Finish sending. The client will not get a second email."
    alertFailure(proposal, actor, "Logging", message, String(error))
    throw new AppError(message)
  }
}
