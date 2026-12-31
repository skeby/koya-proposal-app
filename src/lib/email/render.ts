import { createHash } from "node:crypto"
import { clientPage } from "@/lib/email/layout"
import { buildDocument, canTighten } from "@/lib/proposal/document"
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
  // The same title and facts as on the cover of the proposal, so the two match.
  const cover = buildDocument(input.content)

  return {
    from: input.from,
    to: intake.client_email.trim().toLowerCase(),
    replyTo: input.replyTo,
    subject: `Proposal for ${company}`,
    text: [...before, `You can view the proposal here: ${input.link}`, ...after, `Best regards,\n${sender}\nKoya Talent`].join("\n\n"),
    html: clientPage({
      title: `Proposal for ${company}`, tight: canTighten(company),
      facts: cover.facts.flatMap((f): [string, string][] => (f.value ? [[f.label, oneLine(f.value)]] : [])),
      before, button: { label: "View the proposal", link: input.link }, after, signature: [sender, "Koya Talent"],
    }),
    attachment: `Proposal for ${company}`.replace(/[^\p{L}\p{N} ._-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 100) + ".pdf",
    missing,
  }
}

/** A fingerprint of everything in the email. Send refuses if it no longer matches the preview. */
export const emailFingerprint = (email: ClientEmail, pdfPath: string | null) =>
  createHash("sha256").update(JSON.stringify([email, pdfPath])).digest("hex")
