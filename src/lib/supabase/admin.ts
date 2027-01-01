import "server-only"
import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import { env } from "@/lib/env"
import { AppError } from "@/lib/errors"
import { log, nameless, short, type Level } from "@/lib/log"

let client: SupabaseClient | undefined

/** The server's own connection. It skips the read policies, so it never leaves this folder's callers. */
export function adminClient() {
  client ??= createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SECRET_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  return client
}

/** Postgres refuses NUL and half an emoji, which a text cut to length can end with. One bad character must not lose a save. */
const storable = (args: Record<string, unknown>) =>
  JSON.parse(JSON.stringify(args, (_, v) => (typeof v === "string" ? v.toWellFormed().replaceAll("\0", "") : v))) as Record<string, unknown>

/** These change nothing a person did, and some are called for every open page each minute. In the log, only if they fail. */
const QUIET = /^(find|list)_|^(approval_plan|approval_state|chosen_approvers|client_check|client_page|colleague_has_one|daily_check_missed|dashboard|day_spend|flow_has_people|log_ai_call|open_invite|proposal_spend|pulse|read_notifications|take_delivery_checks|take_notification_emails|take_pushes|take_reminders|waiting_count)$/
/** These save how a step ended. The step itself already has a line, with the reason if it failed. */
const ENDS = /^(fail_run|finish_fill|finish_send|set_pdf)$/

/** A line in the log for one call: which function, for what, and who asked. */
function record(name: string, args: Record<string, unknown>, started: number, end: { data?: unknown; refused?: string; failed?: string }) {
  if (!end.failed && !end.refused && (QUIET.test(name) || (name === "take_drill" && !end.data))) return
  const text = (value: unknown) => (typeof value === "string" ? value : null)
  // A failure that is saved here and has no line of its own, such as a bounce.
  const saved = ENDS.test(name) ? null : text((args.p_detail as { raw?: string } | undefined)?.raw) ?? text(args.p_raw ?? args.p_error ?? args.p_reason)
  const level: Level = end.failed || saved || args.p_level === "error" ? "error" : end.refused ? "warn" : "info"
  log(level, `database.${name}`, {
    id: short(args.p_proposal ?? args.p_id ?? (name === "create_proposal" ? end.data : null)), delivery: short(args.p_delivery), by: short(args.p_actor),
    step: text(args.p_step ?? args.p_type ?? args.p_outcome), ms: Date.now() - started, refused: end.refused && nameless(end.refused), reason: end.failed ?? saved,
  })
}

/** Calls one of the database functions. Messages raised as KOYA1 are written for people. */
export async function rpc<T = void>(name: string, args: Record<string, unknown>): Promise<T> {
  const started = Date.now()
  const { data, error } = await adminClient().rpc(name, storable(args))
  if (error) {
    if (error.code === "KOYA1") {
      record(name, args, started, { refused: error.message })
      throw new AppError(error.message)
    }
    record(name, args, started, { failed: error.message })
    throw new Error(`Database function ${name} failed: ${error.message}`)
  }
  record(name, args, started, { data })
  return data as T
}
