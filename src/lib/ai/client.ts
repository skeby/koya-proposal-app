import "server-only"
import Anthropic, { APIConnectionError, APIConnectionTimeoutError, APIError, APIUserAbortError } from "@anthropic-ai/sdk"
import { env } from "@/lib/env"
import { rpc } from "@/lib/supabase/admin"
import { withoutNames, type Limit, type Model } from "./models"

/** A call that gave nothing usable. `message` is for the screen, `raw` for the log. Neither names the model. */
export class AIError extends Error {
  readonly raw: string
  constructor(message: string, raw: string) {
    super(message)
    this.raw = withoutNames(raw)
  }
}

/** Set by a failure drill: the call is made to fail before it leaves the app. */
export const drillError = () =>
  new AIError("The AI could not be reached (failure drill). Your inputs are saved. Try again.", "failure drill")

const tookTooLong = (error: unknown) => error instanceof APIConnectionTimeoutError || error instanceof APIUserAbortError

function explain(error: unknown): AIError {
  const raw = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
  if (tookTooLong(error)) return new AIError("The AI took too long to answer. Your inputs are saved. Try again in a minute.", raw)
  if (error instanceof APIConnectionError) {
    return new AIError("The AI could not be reached. Your inputs are saved. Try again in a minute.", raw)
  }
  if (error instanceof APIError) {
    if (error.status === 401 || error.status === 403) {
      return new AIError("The app's AI key was rejected. Whoever runs the app needs to check it.", raw)
    }
    if (error.status === 429) return new AIError("The AI is busy (rate limit). Try again in a minute.", raw)
    if (error.status >= 500) return new AIError("The AI is having problems right now. Your inputs are saved. Try again in a few minutes.", raw)
    return new AIError("The AI did not accept the request. The details are in Activity.", raw)
  }
  return new AIError("The AI's answer could not be used. Try again.", raw)
}

const STOPPED: Record<string, string> = {
  max_tokens: "The AI's answer was cut off, so nothing was saved. Shorten the inputs or try again.",
  refusal: "The AI declined to write this. Check the inputs and material for anything unusual.",
  schema_enforcement_failed: "The AI's answer came back in the wrong shape, so nothing was saved. Try again.",
}

/** How a call went, for the log. `message` is what the person saw, `raw` is the technical reason. */
type Outcome = { input: number; output: number; cost: number; ok: boolean; message: string | null; raw: string | null; ms: number }

type Ask = {
  /** Where the call is recorded. A call for a proposal is logged with it. */
  record: (outcome: Outcome) => Promise<unknown>
  /** When a call needs longer than its model usually gets. */
  limit?: Limit
  purpose: string
  model: Model
  system: string
  user: string
  schema: Record<string, unknown>
  maxTokens: number
}

const costOf = (model: Model, input: number, output: number) => (input * model.price.input + output * model.price.output) / 1e6
const longest = (ask: Pick<Ask, "system" | "user" | "maxTokens">, tries: number) => ({ input: Math.ceil((ask.system.length + ask.user.length) / 3) * tries, output: ask.maxTokens * tries })
/** The most a call can be charged, for when we never hear how it ended. */
export const mostItCouldCost = (ask: Pick<Ask, "system" | "user" | "maxTokens" | "model">, tries: number) => {
  const most = longest(ask, tries)
  return costOf(ask.model, most.input, most.output)
}

/** Logs a call with the proposal it was for. */
export const forProposal = (who: { actor: string; proposal: string }, purpose: string, model: Model) => (r: Outcome) =>
  rpc("log_ai_call", {
    p_actor: who.actor, p_id: who.proposal, p_purpose: purpose, p_model: model.id, p_in: r.input, p_out: r.output, p_cost: r.cost, p_ok: r.ok, p_error: r.raw, p_ms: r.ms,
  })

/**
 * One call with a fixed answer format. The SDK retries with a wait on
 * timeouts, rate limits and server errors. Every call is logged with its cost.
 */
export async function askAI(ask: Ask): Promise<unknown> {
  const started = Date.now()
  const limit = ask.limit ?? ask.model.limit
  let usage = { input: 0, output: 0 }
  let tries = 0
  const log = (failure: AIError | null) =>
    ask.record({ ...usage, cost: costOf(ask.model, usage.input, usage.output), ok: !failure, message: failure?.message ?? null, raw: failure?.raw ?? null, ms: Date.now() - started })
      .catch((e) => console.error("[ai log]", ask.purpose, e))

  try {
    const client = new Anthropic({
      apiKey: env("ANTHROPIC_API_KEY"),
      // Only the app's own key: never a login token that happens to be on the machine.
      authToken: null,
      maxRetries: limit.retries, timeout: limit.perTry,
      fetch: (...request) => { tries++; return fetch(...request) },
    })
    const answer = await client.messages.create({
      model: ask.model.id,
      max_tokens: ask.maxTokens,
      system: ask.system,
      messages: [{ role: "user", content: ask.user }],
      ...(ask.model.thinking === "none" ? { thinking: { type: "disabled" as const } } : {}),
      output_config: {
        ...(ask.model.thinking === "none" ? {} : { effort: ask.model.thinking }),
        format: { type: "json_schema", schema: ask.schema },
      },
    }, { signal: AbortSignal.timeout(limit.total) })
    usage = { input: answer.usage.input_tokens, output: answer.usage.output_tokens }
    const reason = answer.stop_reason as string
    if (reason !== "end_turn") {
      throw new AIError(STOPPED[reason] ?? "The AI stopped early, so nothing was saved. Try again.", `stop_reason: ${reason}`)
    }
    const text = answer.content.filter((b) => b.type === "text").at(-1)?.text ?? ""
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      throw new AIError(STOPPED.schema_enforcement_failed, `not JSON: ${text.slice(0, 200)}`)
    }
    await log(null)
    return parsed
  } catch (error) {
    const known = error instanceof AIError ? error : explain(error)
    // A call we gave up on may still be charged, so count the most that every try could cost.
    if (tookTooLong(error)) usage = longest(ask, tries)
    await log(known)
    throw known
  }
}
