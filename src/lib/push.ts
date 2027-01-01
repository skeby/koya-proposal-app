import "server-only"
import { cookies } from "next/headers"
import { generateRequestDetails } from "web-push"
import { appUrl } from "@/lib/env"
import { logError } from "@/lib/log"
import { rpc } from "@/lib/supabase/admin"
import { cookieOptions } from "@/lib/supabase/cookies"
import type { NotificationKind } from "@/lib/types"

/** What a browser hands over when a person turns notifications on. */
export type PushBrowser = { endpoint: string; p256dh: string; auth: string }
export type Browsers = (PushBrowser & { id: string })[]
type Due = { id: number; kind: NotificationKind; note: string | null; actor: string | null; company: string; proposal_id: string; browsers: Browsers }
/** One message and where it goes. A browser shows one message for each tag. */
export type Push = { title: string; body: string; href: string; tag: string; browsers: Browsers }

/** The app's key pair. The browser gets the public half. Without both, nobody is offered it and an open tab does the work. */
const keys = () => {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim(), privateKey = process.env.VAPID_PRIVATE_KEY?.trim()
  return publicKey && privateKey ? { publicKey, privateKey } : null
}
export const pushKey = (): string | null => keys()?.publicKey ?? null

const MAKERS = [".googleapis.com", ".google.com", ".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com"]
/** The address comes from the browser and the server sends to it, so only those of browser makers count. On a computer without Vercel the local stand-in does too. */
export function isPushAddress(address: string): boolean {
  let url: URL
  try { url = new URL(address) } catch { return false }
  if (!process.env.VERCEL && url.hostname === "localhost") return true
  return url.protocol === "https:" && !url.port && !url.username && MAKERS.some((maker) => url.hostname.endsWith(maker))
}

const COOKIE = "koya_push"
/** Remembers this browser for one person. The cookie says which one it is, so signing out can stop it. */
export async function rememberBrowser(actor: string, b: PushBrowser): Promise<void> {
  const id = await rpc<string>("save_push", { p_actor: actor, p_endpoint: b.endpoint, p_p256dh: b.p256dh, p_auth: b.auth })
  ;(await cookies()).set(COOKIE, id, { ...cookieOptions, maxAge: 400 * 86_400 })
}
/** Nothing arrives in this browser any more. Signing out goes on if this fails. */
export async function forgetBrowser(): Promise<void> {
  const jar = await cookies(), id = jar.get(COOKIE)?.value
  if (!id) return
  jar.delete(COOKIE)
  await rpc("drop_push", { p_ids: [id] }).catch((e) => logError("push.forget", e))
}

/** Sends one message, encrypted for that browser. A busy service gets a second try. */
async function send(to: PushBrowser, message: string, pair: { publicKey: string; privateKey: string }): Promise<number> {
  const site = appUrl()
  const { headers, body } = generateRequestDetails({ endpoint: to.endpoint, keys: { p256dh: to.p256dh, auth: to.auth } }, message, {
    vapidDetails: { subject: site.startsWith("https:") ? site : "mailto:nobody@example.com", ...pair },
    // A browser that is closed gets it when it opens, but not a day later: by then the email and the bell have told them.
    TTL: 86_400, urgency: "high", contentEncoding: "aes128gcm",
  })
  delete headers["Content-Length"]
  const once = () => fetch(to.endpoint, { method: "POST", headers: headers as Record<string, string>, body: new Uint8Array(body), redirect: "error", signal: AbortSignal.timeout(10_000) }).then((r) => r.status)
  const status = await once().catch(() => 0)
  return status === 0 || status === 429 || status >= 500 ? once() : status
}

/** What still has to go to browsers about one proposal. The database hands each notification out once. */
export const takePushes = async (proposal: string): Promise<Due[]> => (keys() ? rpc<Due[]>("take_pushes", { p_proposal: proposal }) : [])

/** Sends messages to the browsers of whoever they are for. `proposal` is where a failure is noted: null if it is about several. */
export async function sendPushes(proposal: string | null, pushes: Push[]): Promise<void> {
  const pair = keys()
  if (!pair) return
  const gone: string[] = [], problems: string[] = []
  await Promise.all(pushes.flatMap(({ browsers, ...message }) => browsers.map(async (b) => {
    if (!isPushAddress(b.endpoint)) return
    try {
      const status = await send(b, JSON.stringify(message), pair)
      // The person blocked it, or removed the browser. Not a failure.
      if (status === 404 || status === 410) gone.push(b.id)
      else if (status >= 300) problems.push(`${new URL(b.endpoint).host} answered ${status}`)
    } catch (e) { problems.push(`${new URL(b.endpoint).host}: ${e instanceof Error ? e.message : e}`) }
  })))
  if (gone.length) await rpc("drop_push", { p_ids: gone })
  if (problems.length) await rpc("log_note", {
    p_id: proposal, p_actor: null, p_type: "notification.failed", p_summary: `A notification about ${proposal ? "this proposal" : "several proposals"} could not be sent to a colleague. They still see it in the app.`,
    p_detail: { step: "push", raw: problems.join("; ").slice(0, 500) }, p_level: "error",
  })
}
