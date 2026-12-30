"use client"

import { CircleCheckIcon, CircleDashedIcon, CircleXIcon, CopyIcon, ExternalLinkIcon, MailCheckIcon, MailXIcon, OctagonXIcon, SendIcon, TriangleAlertIcon } from "lucide-react"
import Link from "next/link"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { retryPdf, sendToClient, setClientLink, settleSend } from "@/app/actions"
import { Confirm } from "@/components/confirm"
import { DeliveryWatch } from "@/components/proposal/delivery-watch"
import { Ago } from "@/components/time"
import { useAction } from "@/components/use-action"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import type { ShownDelivery } from "@/lib/proposal/shown"
import type { Status } from "@/lib/types"
import { cn } from "@/lib/utils"

type Props = {
  id: string; status: Status; mine: boolean; decides: boolean; managesClients: boolean; approvedBy: string | null
  delivery: ShownDelivery | null; to: string; saved: boolean; missing: string[]; seen: string | null; link: string | null
  /** Words the PDF cannot print, because its font has no such letters. */
  holes: string[]
  /** Milliseconds until an unfinished send may be finished, and whether it is too old for that. Worked out on the server, because this computer's clock may be wrong. */
  wait: number; tooOld: boolean
  /** Links from versions sent before this one. They keep working until someone turns them off. */
  earlier: { id: string; on: boolean; link: string; at: string }[]
}

function Check({ ok, children }: { ok: boolean | null; children: React.ReactNode }) {
  const Icon = ok === null ? CircleDashedIcon : ok ? CircleCheckIcon : CircleXIcon
  return (
    <li className="flex gap-2.5"><Icon className={cn("mt-0.5 size-4 shrink-0", ok === null ? "text-muted-foreground" : ok ? "text-success" : "text-destructive")} aria-hidden />
      <div className="min-w-0 [overflow-wrap:anywhere]"><span className="sr-only">{ok === null ? "Not done: " : ok ? "Done: " : "Problem: "}</span>{children}</div></li>
  )
}

export function SendPanel(p: Props) {
  const { busy, error, run } = useAction()
  const d = p.delivery
  const live = p.status !== "draft" && p.status !== "in_review" && d
  const sent = p.status === "sent"
  const unfinished = p.status === "sending"
  const unknown = d?.outcome === "unknown"

  // A send blocks a second one for 45 seconds. After that the page offers to finish it.
  const [settled, setSettled] = useState(p.wait === 0)
  useEffect(() => {
    setSettled(p.wait === 0)
    if (!p.wait) return
    const timer = setTimeout(() => setSettled(true), p.wait)
    return () => clearTimeout(timer)
  }, [p.wait])

  const tooOld = p.tooOld
  const ready = Boolean(live && p.mine && !sent && p.saved && d.pdf === "ready" && p.missing.length === 0 && settled)
  const label = unfinished || unknown ? "Finish sending" : p.status === "delivery_failed" ? "Send again" : "Send to client"
  const send = (close: () => void) =>
    run(() => sendToClient(p.id, d!.id, p.seen!), { success: `Sent to ${p.to}`, quiet: true, then: close, failed: close })

  return (
    <div className="grid content-start gap-6">
      {sent && d && (
        <Alert>{d.complained_at ? <TriangleAlertIcon className="text-warning" /> : <CircleCheckIcon className="text-success" />}<AlertTitle>{d.complained_at ? `${d.to_email} marked it as spam` : `Sent to ${d.to_email}`}</AlertTitle>
          <AlertDescription><p>Sent <Ago at={d.sent_at!} />. {d.complained_at ? <>It arrived, but the client marked it as spam <Ago at={d.complained_at} />. Talk to them before you email again.</> : d.delivered_at ? <>Delivered <Ago at={d.delivered_at} />.</> : d.traceable ? <DeliveryWatch proposal={p.id} delivery={d.id} /> : "Marked as sent by hand, so delivery cannot be confirmed here."}</p></AlertDescription></Alert>
      )}
      {(error || p.status === "delivery_failed" || unfinished) && !sent && (
        <Alert variant="destructive"><OctagonXIcon />
          <AlertTitle>{unfinished ? "This send is unfinished" : unknown ? "It is not clear whether the email went out" : p.status === "delivery_failed" ? (d?.outcome === "bounced" ? "The client did not get the email" : "The email was not sent") : "Not sent"}</AlertTitle>
          <AlertDescription>
            <p>{error ?? (tooOld ? "We never heard whether the last attempt went out." : d?.error) ?? (unfinished ? "The app stopped before it could save the result." : "Open Activity for the reason.")}</p>
            {unfinished && !tooOld && !error && <p>Finishing it is safe. If the email already went out, the client does not get it twice.</p>}
            {d?.outcome === "bounced" && <p>Check the address with the client. To change it, choose Edit proposal; the new version needs approval.</p>}
          </AlertDescription></Alert>
      )}

      <section aria-labelledby="checks">
        <h2 id="checks" className="mb-3 font-semibold">Before it goes out</h2>
        <ul className="grid gap-2.5 text-sm">
          <Check ok={live ? true : null}>{live ? `Approved by ${p.approvedBy ?? "an approver"}` : p.status === "in_review" ? "Waiting for approval" : "Needs approval first"}</Check>
          <Check ok={p.saved ? true : live ? false : null}>
            {p.saved ? `${p.to} belongs to a saved client` : !live ? `New client. The approver confirms ${p.to}`
              : <>{p.to} was removed from the clients, so nothing can be sent. {p.managesClients ? <Link href="/clients" className="underline underline-offset-4">Add them again</Link> : "Ask someone who manages clients to add them again."}</>}
          </Check>
          <Check ok={live ? (d.pdf === "ready" ? true : d.pdf === "failed" ? false : null) : null}>
            {!live ? "The PDF is made on approval" : <>
              {d.pdf === "ready" ? <>PDF ready. <a href={`/proposals/${p.id}/pdf`} target="_blank" rel="noreferrer" className="underline underline-offset-4">Open it</a></> : d.pdf === "failed" ? "The PDF could not be created. " : "The PDF is not ready. "}
              {(d.pdf !== "ready" || d.outcome === "rejected") && <Button size="sm" variant="outline" className="mt-2 flex" disabled={busy} onClick={() => run(() => retryPdf(p.id), { success: "PDF created" })}>{busy && <Spinner />}Create the PDF again</Button>}</>}
          </Check>
          {p.holes.length > 0 && <Check ok={false}>The PDF cannot print {p.holes.slice(0, 5).map((w) => `“${w}”`).join(", ")}{p.holes.length > 5 && " and more"}, so the client would see gaps there. The web page shows them correctly. Write them in another way if the PDF matters.</Check>}
          <Check ok={p.missing.length === 0}>{p.missing.length ? `The email is missing: ${p.missing.join(", ")}` : "Every detail in the email is filled in"}</Check>
        </ul>
      </section>

      {p.mine && !sent && (
        <div className="grid gap-2">
          {tooOld ? (
            <div className="grid gap-3">
              <p className="text-sm">This attempt is more than 23 hours old, so the app cannot retry it safely. Ask whoever runs the app whether the email to {p.to} went out, then choose. If it did not go out, you can send it again or edit it.</p>
              <div className="flex flex-wrap gap-2">
                <Confirm busy={busy} title="Mark it as sent?" action="Mark as sent" description={`Use this if you know that the email to ${p.to} went out. Nothing is sent again.`}
                  trigger={<Button disabled={busy}><MailCheckIcon />It went out</Button>}
                  onConfirm={(close) => run(() => settleSend(p.id, d!.id, true), { success: "Marked as sent", then: close, failed: close })} />
                <Confirm busy={busy} title="Mark it as not sent?" action="It did not go out"
                  description={`Use this only if you know that no email went to ${p.to}. If it did go out and you send it again, they get it twice. Nothing is sent now.`}
                  trigger={<Button variant="outline" disabled={busy}><MailXIcon />It did not go out</Button>}
                  onConfirm={(close) => run(() => settleSend(p.id, d!.id, false), { success: "Marked as not sent", then: close, failed: close })} />
              </div>
            </div>
          ) : (
            <Confirm busy={busy} title={`${label === "Finish sending" ? "Finish sending" : "Send"} to ${p.to}?`} action={label} disabled={!p.seen}
              description={label === "Finish sending" ? "If the email already went out, this only saves the record, and the client does not get it twice. If it did not, it goes out now." : "The client gets the email exactly as shown here, with the private link and the PDF. This cannot be undone."}
              trigger={<Button className="justify-self-start" disabled={busy || !ready}>{busy ? <Spinner /> : <SendIcon />}{label}</Button>} onConfirm={send} />
          )}
          {unfinished && !settled && <p className="text-muted-foreground text-xs">You can finish this in under a minute.</p>}
        </div>
      )}

      {live && p.link && (
        <section aria-labelledby="client-link" className="grid gap-3 border-t pt-6">
          <h2 id="client-link" className="font-semibold">Client link</h2>
          <p className="text-muted-foreground text-sm">
            {!d.link_enabled ? "The link is off. Anyone who opens it sees that the proposal is not available."
              : d.first_attempt_at ? "Anyone with this link can read the approved version. Search engines are told to skip it."
              : "The link starts working when you send the email."}
          </p>
          <div className="flex flex-wrap gap-2">
            {d.link_enabled && d.first_attempt_at && <Button asChild size="sm" variant="outline"><a href={p.link} target="_blank" rel="noreferrer"><ExternalLinkIcon />Open</a></Button>}
            {d.link_enabled && d.first_attempt_at && <Button size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(p.link!).then(() => toast.success("Link copied"), () => toast.error("Your browser blocked copying. Open the link instead."))}><CopyIcon />Copy</Button>}
            {(p.mine || p.decides) && d.first_attempt_at && (d.link_enabled ? (
              <Confirm busy={busy} title="Turn off the client link?" action="Turn off" description="The client will no longer be able to open the proposal online. They keep the PDF from the email. You can turn it back on."
                trigger={<Button size="sm" variant="ghost">Turn off</Button>} onConfirm={(close) => run(() => setClientLink(d.id, false), { success: "Link turned off", then: close })} />
            ) : <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => setClientLink(d.id, true), { success: "Link turned on" })}>Turn on</Button>)}
          </div>
        </section>
      )}

      {p.earlier.length > 0 && (
        <section aria-labelledby="earlier-links" className="grid gap-3 border-t pt-6">
          <h2 id="earlier-links" className="font-semibold">Links to earlier versions</h2>
          <p className="text-muted-foreground text-sm">The client can still open these. Once a newer version is sent, each one says so. Turn one off if it should no longer be read.</p>
          <ul className="divide-y rounded-lg border text-sm">
            {p.earlier.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span>Sent <Ago at={e.at} />{!e.on && <span className="text-muted-foreground"> (off)</span>}</span>
                <span className="flex gap-1">
                  {e.on && <Button asChild size="sm" variant="ghost"><a href={e.link} target="_blank" rel="noreferrer">Open</a></Button>}
                  {(p.mine || p.decides) && <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => setClientLink(e.id, !e.on), { success: e.on ? "Link turned off" : "Link turned on" })}>{e.on ? "Turn off" : "Turn on"}</Button>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
