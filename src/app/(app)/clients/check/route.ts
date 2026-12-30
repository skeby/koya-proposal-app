import { getMe } from "@/lib/auth"
import { clientCheck } from "@/lib/data"

/** What is known about the client in the form: saved already, and other proposals for them. A POST, for the same reasons as /clients/find. */
export async function POST(request: Request) {
  if (!(await getMe())) return Response.json({ error: "Signed out" }, { status: 401 })
  const { email, company, except } = (await request.json().catch(() => ({}))) as { email?: unknown; company?: unknown; except?: unknown }
  if (typeof email !== "string" || typeof company !== "string") return Response.json({ error: "Not a client" }, { status: 400 })
  return Response.json(await clientCheck(email.slice(0, 300), company.slice(0, 300), typeof except === "string" ? except : null), { headers: { "cache-control": "no-store" } })
}
