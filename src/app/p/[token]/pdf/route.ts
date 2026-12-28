import { clientPage } from "@/lib/client-page"
import { renderClientEmail } from "@/lib/email/render"
import { adminClient } from "@/lib/supabase/admin"

export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const page = await clientPage((await params).token)
  const file = page?.pdf_path ? await adminClient().storage.from("proposal-pdfs").download(page.pdf_path) : null
  if (!page || !file?.data) return new Response("This proposal is not available.", { status: 404 })
  const name = renderClientEmail({ content: page.content, link: "x", from: "", replyTo: "" }).attachment
  return new Response(file.data, {
    headers: {
      "Content-Type": "application/pdf", "Cache-Control": "private, no-store",
      "Content-Disposition": `attachment; filename="proposal.pdf"; filename*=UTF-8''${encodeURIComponent(name)}`,
    },
  })
}
