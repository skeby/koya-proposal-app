import { getMe } from "@/lib/auth"
import { findApprovers } from "@/lib/data"
import { MOST_TEXT } from "@/lib/pages"
import { can } from "@/lib/permissions"

/** The next 20 people who can approve, for a search, while someone types. A POST, for the same reasons as the search for clients. */
export async function POST(request: Request) {
  const me = await getMe()
  if (!me) return Response.json({ error: "Signed out" }, { status: 401 })
  if (!can(me, "set_approval_flow")) return Response.json({ error: "Not allowed" }, { status: 403 })
  const { text, skip } = (await request.json().catch(() => ({}))) as { text?: unknown; skip?: unknown }
  if (typeof text !== "string" || !Number.isInteger(skip) || (skip as number) < 0) return Response.json({ error: "Not a search" }, { status: 400 })
  return Response.json(await findApprovers(text.slice(0, MOST_TEXT), skip as number), { headers: { "cache-control": "no-store" } })
}
