import { logError } from "@/lib/log"

/** An error whose message was written for the person using the app. */
export class AppError extends Error {}

export type Result<T = void> = { ok: true; data: T } | { ok: false; message: string }

/** What to show for any error. Unexpected ones are logged and kept vague on screen. */
export function messageFor(error: unknown): string {
  if (error instanceof AppError) return error.message
  // What Next's notFound() throws, for example when someone else deleted the proposal that is open here.
  if (String((error as { digest?: unknown } | null)?.digest).endsWith(";404")) return "This proposal does not exist any more. It may have been deleted."
  logError("action.failed", error)
  // A missing setting is named in the log, for whoever runs the app.
  if (error instanceof Error && error.message.startsWith("The server setting")) return "The app is not set up completely, so this did not work. Ask whoever runs the app to look at it."
  return "Something went wrong in the app. Reload the page to see where things stand, then try again."
}
