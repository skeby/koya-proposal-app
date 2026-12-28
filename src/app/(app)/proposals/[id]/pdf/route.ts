import { getMe } from "@/lib/auth"
import { getDelivery, getProposal } from "@/lib/data"
import { adminClient } from "@/lib/supabase/admin"

/** The stored PDF, for signed-in people who may read this proposal. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getMe())) return new Response("Sign in first.", { status: 401 })
  const { id } = await params
  await getProposal(id)
  const path = (await getDelivery(id))?.pdf_path
  const file = path ? await adminClient().storage.from("proposal-pdfs").download(path) : null
  if (!file?.data) return new Response("The PDF is not available.", { status: 404 })
  return new Response(file.data, { headers: { "Content-Type": "application/pdf", "Content-Disposition": "inline", "Cache-Control": "private, no-store" } })
}
