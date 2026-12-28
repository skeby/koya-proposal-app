import "server-only"

/** Reads a server setting. A missing one is named, so a bad deployment is easy to spot. */
export function env(name: string): string {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`The server setting ${name} is missing.`)
  return value
}

/** The public address of the app, without a trailing slash. Used in client links. */
export function appUrl(): string {
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL
  let set = process.env.APP_URL?.trim()
  // A localhost address copied into Vercel would put dead links in client emails.
  if (vercel && set && /^https?:\/\/(localhost|127\.)/.test(set)) set = undefined
  return (set || (vercel ? `https://${vercel}` : "http://localhost:3000")).replace(/\/+$/, "")
}
