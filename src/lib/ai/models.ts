import "server-only"

/**
 * The models the app uses. This is the only file that names them: the pages, the log and the emails say what happened, not who did it.
 *
 * To use another Claude model, change it here, with its price, and run the notes in test/live-notes.md again,
 * because the instructions were tried on these two. For another company's model, client.ts changes too: it is
 * the only file that talks to the company.
 */
export type Model = {
  id: string
  /** US dollars per million tokens. The daily limit is counted with these. */
  price: { input: number; output: number }
  /** How long one try and the whole call may take, in milliseconds. */
  limit: Limit
  /** "none" for short sorting work. "medium" lets the model think before it writes. */
  thinking: "none" | "medium"
}
export type Limit = { retries: number; perTry: number; total: number }

// Together a check and a draft stay under 4 minutes, when the app treats a run as dead, and under Vercel's
// limit of 5. The prices are from the Claude pricing page on 28 December 2026.

/** Writes the proposal. */
export const WRITER: Model = {
  id: "claude-sonnet-5-6", price: { input: 2, output: 10 }, limit: { retries: 2, perTry: 85_000, total: 175_000 }, thinking: "medium",
}
/** Sorts the notes into the form and checks the inputs. */
export const CHECKER: Model = {
  id: "claude-haiku-5-5", price: { input: 0.1, output: 0.5 }, limit: { retries: 1, perTry: 15_000, total: 32_000 }, thinking: "none",
}

/** Technical reasons are shown in Activity, and some of them name the model or the company behind it. */
export const withoutNames = (raw: string) => raw.replace(/claude[\w.-]*/gi, "[model]").replace(/anthropic/gi, "[provider]")
