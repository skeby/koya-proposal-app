import { getMe } from "@/lib/auth"
import { MOST_TEXT } from "@/lib/clients"
import { findClients } from "@/lib/data"

/**
 * The next 20 clients for a search, while someone types. A plain request, because server actions wait for each other, and an
 * answer to an older text has to be dropped. A POST, so that names and addresses do not end up in the log of addresses.
 */
export async function POST(request: Request) {
  if (!(await getMe())) return Response.json({ error: "Signed out" }, { status: 401 })
  const { text, skip } = (await request.json().catch(() => ({}))) as { text?: unknown; skip?: unknown }
  if (typeof text !== "string" || !Number.isInteger(skip) || (skip as number) < 0) return Response.json({ error: "Not a search" }, { status: 400 })
  return Response.json(await findClients(text.slice(0, MOST_TEXT), skip as number), { headers: { "cache-control": "no-store" } })
}
