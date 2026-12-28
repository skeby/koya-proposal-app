/** An error whose message was written for the person using the app. */
export class AppError extends Error {}

export type Result<T = void> = { ok: true; data: T } | { ok: false; message: string }

/** What to show for any error. Unexpected ones are logged and kept vague on screen. */
export function messageFor(error: unknown): string {
  if (error instanceof AppError) return error.message
  console.error("[unexpected]", error)
  if (error instanceof Error && error.message.startsWith("The server setting")) return error.message
  return "Something went wrong on the server. Reload the page to see where things stand, then try again."
}
