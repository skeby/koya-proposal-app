import { PaperclipIcon } from "lucide-react"
import type { ClientEmail } from "@/lib/email/render"

/** Draws the exact email that would be sent, inside a frame that cannot run anything. */
export function EmailPreview({ email, note }: { email: ClientEmail; note?: string }) {
  const rows = [["From", email.from], ["To", email.to], ["Replies go to", email.replyTo], ["Subject", email.subject]]
  return (
    <section aria-label="Email preview" className="overflow-hidden rounded-lg border">
      <dl className="grid gap-1.5 border-b p-4 text-sm">
        {rows.map(([k, v]) => <div key={k} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2"><dt className="text-muted-foreground">{k}</dt><dd className="[overflow-wrap:anywhere]">{v}</dd></div>)}
        <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2"><dt className="text-muted-foreground">Attached</dt><dd className="flex items-center gap-1.5"><PaperclipIcon className="size-3.5 shrink-0" aria-hidden />{email.attachment}</dd></div>
      </dl>
      {/* Links aim at a new tab, which the sandbox blocks, so a click cannot blank the preview. The frame cannot measure
          itself without running something, so it is as high as a usual email, and a longer one scrolls. */}
      <iframe title="The email the client will get" sandbox="" srcDoc={email.html.replace("<head>", '<head><base target="_blank">')} className="block h-[72rem] w-full bg-white sm:h-[57rem]" />
      {note && <p className="text-muted-foreground border-t p-4 text-xs">{note}</p>}
    </section>
  )
}
