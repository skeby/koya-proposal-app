import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs"
import { dirname } from "node:path"

/**
 * The technical log: one line for every step on the server, on the console and in logs/app.log. It is for whoever runs
 * the app. What people did, in words for them, is in the database and on the Activity page.
 *
 *   2026-12-31T12:45:02.123Z INFO  database.submit_proposal id=1f0c2b7a by=98fe12aa ms=14
 *
 * It says which step, for which proposal and how long it took, never what is in a proposal: no notes, names or addresses.
 * On Vercel a file does not last, so there the lines only go to its own log.
 */
export type Level = "info" | "warn" | "error"
type Facts = Record<string, string | number | boolean | null | undefined>

const MAX_BYTES = 5_000_000
const file = () => (process.env.VERCEL ? null : process.env.LOG_FILE?.trim() || "logs/app.log")

/** Takes out what must not be in a log: keys, private links, email addresses and what the AI wrote. */
export const safe = (text: string) => text
  .replace(/\bnot JSON: [\s\S]*/, "not JSON")
  .replace(/\b(?:sk-ant-|sb_secret_|sb_publishable_|re_|whsec_)[\w-]{6,}|\beyJ[\w-]+\.[\w.-]+/g, "[key]")
  .replace(/\bBearer\s+\S+/gi, "Bearer [key]")
  .replace(/\/(p|join)\/[\w-]+/g, "/$1/[link]")
  .replace(/[^\s<>"'(),:;=]+@[^\s<>"'(),:;=]+\.[^\s<>"'(),:;=]+/g, "[address]")

/** Some refusals name a person or a client, because the page shows them. The log does not need the name. */
export const nameless = (text: string) => text
  .replace(/^(?!You |Nobody |Someone ).+?(?= (?:is already (?:on|saved)|was already added|already approved|has no access|at .+ is a new client))/, "[name]")
  .replace(/(?<=saved for ).+(?=\.$)|(?<=^\[name\] at ).+(?= is a new client)|(?<=may email ).+(?= before you)|(?<=^Someone else changed )(?!the ).+(?= while)/g, "[name]")

/** One fact, in quotes if it has a space, so that a line can be split at its spaces. */
function written(value: string | number | boolean): string {
  const text = safe(String(value)).slice(0, 500)
  return /^[\w.,:/@$%+[\]-]+$/.test(text) ? text : JSON.stringify(text)
}

export const lineOf = (at: Date, level: Level, step: string, facts: Facts = {}) =>
  [at.toISOString(), level.toUpperCase().padEnd(5), step, ...Object.entries(facts).flatMap(([k, v]) => (v === null || v === undefined || v === "" ? [] : [`${k}=${written(v)}`]))].join(" ")

let ready: string | null = null, broken: string | null = null
/** Never throws: a full disk must not stop a proposal. It says so once, and then only the console has the lines. */
function write(line: string) {
  const path = file()
  if (!path || path === broken) return
  try {
    if (ready !== path) {
      mkdirSync(dirname(path), { recursive: true })
      // Starts again when it is large, and keeps the one before.
      if ((statSync(path, { throwIfNoEntry: false })?.size ?? 0) > MAX_BYTES) renameSync(path, `${path}.old`)
      ready = path
    }
    appendFileSync(path, line + "\n")
  } catch (error) {
    broken = path
    console.error("The log file could not be written:", error instanceof Error ? error.message : error)
  }
}

export function log(level: Level, step: string, facts?: Facts) {
  const line = lineOf(new Date(), level, step, facts)
  console[level === "info" ? "log" : level](line)
  write(line)
}

/** The technical reason, from anything that was thrown. */
export const reasonOf = (error: unknown) => (error instanceof Error ? `${error.name === "Error" ? "" : `${error.name}: `}${error.message}` : typeof error === "string" ? error : JSON.stringify(error) ?? "unknown")
export const logError = (step: string, error: unknown, facts: Facts = {}) => log("error", step, { ...facts, reason: reasonOf(error) })

/** The start of an id is enough to find it, also in the address of the page. */
export const short = (id: unknown) => (typeof id === "string" ? id.slice(0, 8) : null)
