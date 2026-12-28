import "server-only"

/** Reads a server setting. A missing one is named, so a bad deployment is easy to spot. */
export function env(name: string): string {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`The server setting ${name} is missing.`)
  return value
}

/** The public address of the app, without a trailing slash. Used in client links. */
export function appUrl(): string {
  const set = process.env.APP_URL?.trim()
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL
  return (set || (vercel ? `https://${vercel}` : "http://localhost:3000")).replace(/\/+$/, "")
}
