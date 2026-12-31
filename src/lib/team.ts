import "server-only"
import { createHash, randomBytes } from "node:crypto"
import { sendLink } from "@/lib/email/send"
import { appUrl } from "@/lib/env"
import { logError } from "@/lib/log"
import { rpc } from "@/lib/supabase/admin"
import { MIN_PASSWORD } from "@/lib/limits"
import type { Me } from "@/lib/types"

/** The secret part of a link: 32 random bytes, which nobody can guess. The database only gets its fingerprint. */
export const newToken = () => randomBytes(32).toString("base64url")
export const hashOf = (token: string) => createHash("sha256").update(token).digest("hex")

/** Why this cannot be a password, or null. Longer than 72 bytes is refused because Supabase cannot store it. */
export function passwordProblem(password: string): string | null {
  if ([...password].length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`
  if (Buffer.byteLength(password) > 72) return "This password is too long. Use up to 72 characters."
  return new Set(password).size < 4 ? "This password is easy to guess. Choose another one." : null
}

/** Emails the link. A failure is logged with its reason, and the person can be sent another one. */
export async function mailLink(input: { person: string; actor: Pick<Me, "id" | "full_name">; token: string; email: string; name: string; role: string; invited: boolean }): Promise<boolean> {
  const hash = hashOf(input.token)
  const problem = await sendLink({ to: input.email, name: input.name, by: input.actor.full_name, role: input.role, invited: input.invited, link: `${appUrl()}/join/${input.token}`, key: hash.slice(0, 32) })
  if (problem === null) {
    // If only this fails, the page says that the email was not sent, and sending another one is safe.
    if (input.invited) await rpc("invite_sent", { p_person: input.person, p_token_hash: hash }).catch((e) => logError("activity.invite_sent", e))
    return true
  }
  await rpc("log_note", {
    p_id: null, p_actor: input.actor.id, p_type: "team.link_failed", p_summary: `The email with a link for ${input.name} did not go out. Send it again from the Team page`,
    p_detail: { step: "email", raw: problem.slice(0, 500) }, p_level: "error",
  }).catch((e) => logError("activity.note", e))
  return false
}
