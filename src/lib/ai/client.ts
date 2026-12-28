import "server-only"
import Anthropic, { APIConnectionError, APIConnectionTimeoutError, APIError, APIUserAbortError } from "@anthropic-ai/sdk"
import { env } from "@/lib/env"
import { rpc } from "@/lib/supabase/admin"

export const WRITER = "claude-sonnet-5-6"
export const CHECKER = "claude-haiku-5-5"

/** US dollars per million tokens, from the Claude pricing page on 28 December 2026. */
const PRICE: Record<string, { input: number; output: number }> = {
  [WRITER]: { input: 2, output: 10 },
  [CHECKER]: { input: 0.1, output: 0.5 },
}

/** A Claude call that gave nothing usable. `message` is for the screen, `raw` for the log. */
export class ClaudeError extends Error {
  constructor(message: string, readonly raw: string) {
    super(message)
  }
}

/** Set by a failure drill: the call is made to fail before it leaves the app. */
export const drillError = () =>
  new ClaudeError("Claude could not be reached (failure drill). Your inputs are saved. Try again.", "failure drill")

const tookTooLong = (error: unknown) => error instanceof APIConnectionTimeoutError || error instanceof APIUserAbortError

/**
 * How long one try and the whole call may take. Together a check and a draft stay under
 * 4 minutes, when the app treats a run as dead, and under Vercel's limit of 5.
 */
const LIMITS: Record<string, { retries: number; perTry: number; total: number }> = {
  [WRITER]: { retries: 2, perTry: 85_000, total: 175_000 },
  [CHECKER]: { retries: 1, perTry: 15_000, total: 32_000 },
}

function explain(error: unknown): ClaudeError {
  const raw = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
  if (tookTooLong(error)) return new ClaudeError("Claude took too long to answer. Your inputs are saved. Try again in a minute.", raw)
  if (error instanceof APIConnectionError) {
    return new ClaudeError("Claude could not be reached. Your inputs are saved. Try again in a minute.", raw)
  }
  if (error instanceof APIError) {
    if (error.status === 401 || error.status === 403) {
      return new ClaudeError("The app's Claude key was rejected. Whoever runs the app needs to check it.", raw)
    }
    if (error.status === 429) return new ClaudeError("Claude is busy (rate limit). Try again in a minute.", raw)
    if (error.status >= 500) return new ClaudeError("Claude is having problems right now. Your inputs are saved. Try again in a few minutes.", raw)
    return new ClaudeError("Claude did not accept the request. The details are in Activity.", raw)
  }
  return new ClaudeError("Claude's answer could not be used. Try again.", raw)
}

const STOPPED: Record<string, string> = {
  max_tokens: "Claude's answer was cut off, so nothing was saved. Shorten the inputs or try again.",
  refusal: "Claude declined to write this. Check the inputs and material for anything unusual.",
  schema_enforcement_failed: "Claude's answer came back in the wrong shape, so nothing was saved. Try again.",
}

type Ask = {
  actor: string
  proposal: string
  purpose: string
  model: string
  system: string
  user: string
  schema: Record<string, unknown>
  maxTokens: number
}

/**
 * One Claude call with a fixed answer format. The SDK retries with a wait on
 * timeouts, rate limits and server errors. Every call is logged with its cost.
 */
export async function askClaude(ask: Ask): Promise<unknown> {
  const started = Date.now()
  const limit = LIMITS[ask.model]
  let usage = { input: 0, output: 0 }
  let tries = 0
  const log = (ok: boolean, error: string | null) =>
    rpc("log_ai_call", {
      p_actor: ask.actor, p_id: ask.proposal, p_purpose: ask.purpose, p_model: ask.model,
      p_in: usage.input, p_out: usage.output,
      p_cost: (usage.input * PRICE[ask.model].input + usage.output * PRICE[ask.model].output) / 1e6,
      p_ok: ok, p_error: error, p_ms: Date.now() - started,
    }).catch((e) => console.error("[ai log]", e))

  try {
    const client = new Anthropic({
      apiKey: env("ANTHROPIC_API_KEY"),
      // Only the app's own key: never a login token that happens to be on the machine.
      authToken: null,
      maxRetries: limit.retries, timeout: limit.perTry,
      fetch: (...request) => { tries++; return fetch(...request) },
    })
    const answer = await client.messages.create({
      model: ask.model,
      max_tokens: ask.maxTokens,
      system: ask.system,
      messages: [{ role: "user", content: ask.user }],
      // Sonnet 5.6 always thinks first; medium effort is its default. The input
      // check is a short classification, so Haiku answers without thinking.
      ...(ask.model === CHECKER ? { thinking: { type: "disabled" as const } } : {}),
      output_config: {
        ...(ask.model === WRITER ? { effort: "medium" as const } : {}),
        format: { type: "json_schema", schema: ask.schema },
      },
    }, { signal: AbortSignal.timeout(limit.total) })
    usage = { input: answer.usage.input_tokens, output: answer.usage.output_tokens }
    const reason = answer.stop_reason as string
    if (reason !== "end_turn") {
      throw new ClaudeError(STOPPED[reason] ?? "Claude stopped early, so nothing was saved. Try again.", `stop_reason: ${reason}`)
    }
    const text = answer.content.filter((b) => b.type === "text").at(-1)?.text ?? ""
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      throw new ClaudeError(STOPPED.schema_enforcement_failed, `not JSON: ${text.slice(0, 200)}`)
    }
    await log(true, null)
    return parsed
  } catch (error) {
    const known = error instanceof ClaudeError ? error : explain(error)
    // A call we gave up on may still be charged, so count the most that every try could cost.
    if (tookTooLong(error)) usage = { input: Math.ceil((ask.system.length + ask.user.length) / 3) * tries, output: ask.maxTokens * tries }
    await log(false, known.raw)
    throw known
  }
}
