import "server-only"
import { within } from "@/lib/within"

export type Alert = { company: string; step: string; message: string; detail: string; link: string }

/**
 * The body each service expects. Slack takes "text" and Discord "content"; anything else gets the parts as they are.
 * Company names are typed by people, so nothing in them may ping a whole channel or turn into a link.
 */
export function channelBody(url: string, a: Alert): object {
  const { hostname } = new URL(url)
  const plain = (s: string) => s.replace(/[<>*_`~|]/g, "").replace(/@/g, "@\u200b").replace(/\s+/g, " ").trim()
  const lines = [`Proposal app: ${plain(a.step)} failed for ${plain(a.company)}`, plain(a.message), a.detail && `Technical reason: ${plain(a.detail)}`, a.link].filter(Boolean).join("\n").slice(0, 1900)
  if (hostname === "hooks.slack.com") return { text: lines, unfurl_links: false }
  if (/(^|\.)discord(app)?\.com$/.test(hostname)) return { content: lines, allowed_mentions: { parse: [] } }
  return { app: "koya-proposals", text: lines, step: a.step, company: a.company, message: a.message, detail: a.detail, link: a.link }
}

/**
 * Posts a failure to the engineering or support channel in ALERT_WEBHOOK_URL. It does not go through the email service,
 * so an outage there does not silence it. Never throws: null means it arrived, otherwise the reason. The address is a
 * secret, so it is never in the reason.
 */
export async function postAlert(alert: Alert): Promise<string | null> {
  const url = process.env.ALERT_WEBHOOK_URL?.trim()
  if (!url) return "ALERT_WEBHOOK_URL is not set"
  try {
    if (new URL(url).protocol !== "https:" && !/^http:\/\/localhost[:/]/.test(url)) return "ALERT_WEBHOOK_URL has to start with https"
    const answer = await within(5_000, "The alert channel", fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(channelBody(url, alert)), redirect: "error" }))
    return answer.ok ? null : `The alert channel answered ${answer.status}`
  } catch (error) {
    return error instanceof Error && error.message.startsWith("The alert channel") ? error.message : "The alert channel could not be reached"
  }
}
