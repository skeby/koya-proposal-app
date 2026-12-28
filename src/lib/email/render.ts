import { createHash } from "node:crypto"
import { isBlank } from "@/lib/proposal/fields"
import type { Content } from "@/lib/types"

/**
 * The client email, from Koya's template. The preview and the send both call this,
 * with the same approved content, so what is previewed is what goes out.
 */
export type ClientEmail = {
  from: string
  to: string
  replyTo: string
  subject: string
  text: string
  html: string
  attachment: string
  /** Template details with no value. Sending is refused while there are any. */
  missing: string[]
}

const escape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")

const oneLine = (s: string) => s.replace(/[\r\n\t]+/g, " ").trim()

export function renderClientEmail(input: { content: Content; link: string; from: string; replyTo: string }): ClientEmail {
  const { intake } = input.content
  const client = oneLine(intake.client_name)
  const company = oneLine(intake.company_name)
  const sender = oneLine(intake.salesperson_name)
  const missing = [
    [client, "client name"], [company, "company"], [sender, "salesperson"], [intake.client_email, "client email"], [input.link, "proposal link"],
  ].filter(([v]) => isBlank(v)).map(([, label]) => label)

  const before = [
    `Hi ${client},`,
    "Thanks again for taking the time to speak with us. Based on our conversation, we have put together a customized proposal for your review.",
  ]
  const after = [
    "This document outlines the project scope, timeline, pricing details, and recommended approach. A PDF copy is attached.",
    "If you have any questions or would like to make adjustments, feel free to reach out. We are happy to iterate with you.",
    "Looking forward to hearing your thoughts.",
  ]
  const p = (s: string) => `<p style="margin:0 0 16px">${escape(s)}</p>`

  return {
    from: input.from,
    to: intake.client_email.trim().toLowerCase(),
    replyTo: input.replyTo,
    subject: `Proposal for ${company}`,
    text: [...before, `You can view the proposal here: ${input.link}`, ...after, `Best regards,\n${sender}\nKoya Talent`].join("\n\n"),
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:24px;background:#ffffff;color:#171717;font-family:-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6">
<div style="max-width:560px;margin:0 auto;overflow-wrap:anywhere">
${before.map(p).join("\n")}
<p style="margin:0 0 12px"><a href="${escape(input.link)}" style="display:inline-block;background:#171717;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600">View the proposal</a></p>
<p style="margin:0 0 24px;font-size:13px;color:#525252">Or open this link: <a href="${escape(input.link)}" style="color:#525252">${escape(input.link)}</a></p>
${after.map(p).join("\n")}
<p style="margin:0">Best regards,<br>${escape(sender)}<br>Koya Talent</p>
</div></body></html>`,
    attachment: `Proposal for ${company}`.replace(/[^\p{L}\p{N} ._-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 100) + ".pdf",
    missing,
  }
}

/** A fingerprint of everything in the email. Send refuses if it no longer matches the preview. */
export const emailFingerprint = (email: ClientEmail, pdfPath: string | null) =>
  createHash("sha256").update(JSON.stringify([email, pdfPath])).digest("hex")
