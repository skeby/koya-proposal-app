import "server-only"
import Anthropic, { APIConnectionError, APIConnectionTimeoutError, APIError, APIUserAbortError } from "@anthropic-ai/sdk"
import { env } from "@/lib/env"
import { log as logLine, logError, short } from "@/lib/log"
import { rpc } from "@/lib/supabase/admin"
import { withoutNames, type Limit, type Model } from "./models"

/** A call that gave nothing usable. `message` is for the screen, `raw` for the log. Neither names the model. */
export class AIError extends Error {
  readonly raw: string
  /** `stuck`: trying again cannot help until someone fixes the app. */
  constructor(message: string, raw: string, readonly stuck = false) {
    super(message)
    this.raw = withoutNames(raw)
  }
}

/** Set by a failure drill: the call is made to fail before it leaves the app. */
export const drillError = () =>
  new AIError("Writing is not available right now (failure drill). Your work is saved. Try again.", "failure drill")

const tookTooLong = (error: unknown) => error instanceof APIConnectionTimeoutError || error instanceof APIUserAbortError

/** For a wrong, expired or unpaid key, or a model that is gone. Someone has to fix it, so nobody is told to try again. */
const UNAVAILABLE = "Writing is not available, and trying again will not help yet. Your work is saved. Ask whoever runs the app to look at it."

function explain(error: unknown): AIError {
  const raw = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
  if (tookTooLong(error)) return new AIError("This took too long. Your work is saved. Try again in a minute.", raw)
  if (error instanceof APIConnectionError) return new AIError("Writing is not available for a moment. Your work is saved. Try again in a minute.", raw)
  if (error instanceof APIError) {
    const { status } = error
    if (status === 401 || status === 402 || status === 403 || status === 404 || /credit|billing/i.test(error.message)) return new AIError(UNAVAILABLE, raw, true)
    if (status === 429) return new AIError("Writing is busy for a moment. Your work is saved. Try again in a minute.", raw)
    if (status >= 500) return new AIError("Writing is not working right now. Your work is saved. Try again in a few minutes.", raw)
    return new AIError("This could not be processed. Your work is saved. Shorten the notes or files, then try again.", raw)
  }
  return new AIError(UNUSABLE, raw)
}

export const UNUSABLE = "The text that came back could not be used, so nothing was changed. Try again."
const STOPPED: Record<string, string> = {
  max_tokens: "The text got too long to finish, so nothing was changed. Shorten the notes or files, then try again.",
  refusal: "Writing this was refused, so nothing was changed. Look for anything unusual in the inputs and files.",
}

/** How a call went, for the log. `message` is what the person saw, `raw` is the technical reason. */
type Outcome = { input: number; output: number; cost: number; ok: boolean; message: string | null; raw: string | null; ms: number }

type Ask = {
  /** The proposal it is for, if there is one yet. */
  about?: string
  /** Where the call is recorded. A call for a proposal is logged with it. */
  record: (outcome: Outcome) => Promise<unknown>
  /** When a call needs longer than its model usually gets. */
  limit?: Limit
  /** Puts back what was hidden from the AI. */
  show: (answer: unknown) => unknown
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
  const log = (failure: AIError | null) => {
    logLine(failure ? "error" : "info", `ai.${ask.purpose}`, { id: short(ask.about), tokens_in: usage.input, tokens_out: usage.output, cost: `$${costOf(ask.model, usage.input, usage.output).toFixed(4)}`, tries, ms: Date.now() - started, reason: failure?.raw })
    return ask.record({ ...usage, cost: costOf(ask.model, usage.input, usage.output), ok: !failure, message: failure?.message ?? null, raw: failure?.raw ?? null, ms: Date.now() - started })
      .catch((e) => logError("ai.record", e))
  }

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
      throw new AIError(STOPPED[reason] ?? UNUSABLE, `stop_reason: ${reason}`)
    }
    const text = answer.content.filter((b) => b.type === "text").at(-1)?.text ?? ""
    let parsed: unknown
    try {
      parsed = ask.show(JSON.parse(text))
    } catch {
      throw new AIError(UNUSABLE, `not JSON: ${text.slice(0, 200)}`)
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
