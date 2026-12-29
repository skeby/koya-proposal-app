import type { Metadata } from "next"
import { DownloadIcon } from "lucide-react"
import { notFound } from "next/navigation"
import { Paper } from "@/components/proposal/paper"
import { clientPage } from "@/lib/client-page"
import { buildDocument } from "@/lib/proposal/document"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: { absolute: "Proposal from Koya Talent" }, robots: { index: false, follow: false } }

/** What the client opens from the email. No account, no app navigation, just the proposal. */
export default async function ClientPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const page = await clientPage(token)
  if (!page) notFound()
  return (
    <div className="paper min-h-svh">
      <main className="mx-auto max-w-2xl px-5 py-10 sm:py-16">
        <div className="mb-10 flex items-center justify-between gap-4 text-sm">
          <span className="font-semibold">Koya Talent</span>
          {page.pdf_path && <a href={`/p/${token}/pdf`} className="flex items-center gap-1.5 rounded-md border px-3 py-1.5 hover:bg-neutral-50"><DownloadIcon className="size-4" aria-hidden />Download PDF</a>}
        </div>
        {page.newer && <p className="mb-10 rounded-md border px-4 py-3 text-sm">We have sent you a newer version of this proposal. Please use the link in our latest email.</p>}
        <Paper doc={buildDocument(page.content)} />
      </main>
    </div>
  )
}
