import { getPulse } from "@/lib/data"
import { logError } from "@/lib/log"

/**
 * Asked by every open page, about three times a minute: is there anything new for me? A plain request, because a server
 * action would wait behind a draft that is being written. Outside /api, so the session is kept fresh like for a page.
 */
export async function GET() {
  try {
    return Response.json(await getPulse(), { headers: { "cache-control": "no-store" } })
  } catch (error) {
    logError("pulse.failed", error)
    return Response.json({ error: "Not available" }, { status: 503, headers: { "cache-control": "no-store" } })
  }
}
