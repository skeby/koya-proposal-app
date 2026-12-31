import type { Instrumentation } from "next"

/** Next.js calls this once when the server starts. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") (await import("@/lib/started")).started()
}

/** Next.js calls this for every error that nothing else caught: the person sees "This page could not load" with the same reference. */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return
  const { logError } = await import("@/lib/log")
  logError("page.failed", error, { path: request.path.split("?")[0], method: request.method, kind: context.routeType, reference: (error as { digest?: string } | null)?.digest })
}
