"use client"

import { useEffect, useState } from "react"
import { setNotifyByEmail } from "@/app/actions"
import { browserNoticesOn, browserPermission, onNoticesChange, turnOffBrowserNotices, turnOnBrowserNotices } from "@/components/browser-notices"
import { useAction } from "@/components/use-action"
import { Switch } from "@/components/ui/switch"

function Row({ title, id, note, control, children }: { title: string; id?: string; note: React.ReactNode; control?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <li className="grid gap-3 px-4 py-4">
      <div className="flex items-start justify-between gap-6">
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <p id={id} className="text-sm font-medium">{title}</p>
          <div className="text-muted-foreground text-sm text-pretty">{note}</div>
        </div>
        {control && <div className="flex min-h-5 shrink-0 items-center">{control}</div>}
      </div>
      {children}
    </li>
  )
}

export function NotificationSettings(props: { email: string; on: boolean }) {
  return (
    <ul className="divide-y rounded-lg border">
      <Row title="In-app notifications" note="Shown under the bell." control={<span className="text-muted-foreground text-sm">Always on</span>} />
      <BrowserRow />
      <EmailRow {...props} />
    </ul>
  )
}

/** Only the browser knows the answer, so the server cannot draw this switch. */
function BrowserRow() {
  const [state, setState] = useState<{ permission: string; on: boolean } | null>(null)
  const look = () => setState({ permission: browserPermission(), on: browserNoticesOn() })
  useEffect(() => { look(); return onNoticesChange(look) }, [])
  const flip = async (on: boolean) => {
    if (on) await turnOnBrowserNotices(); else await turnOffBrowserNotices()
    look()
  }
  const note = state?.permission === "missing" ? /iphone|ipad/i.test(navigator.userAgent) ? "To get these on an iPhone or iPad, add the app to your Home Screen and open it from there." : "Not available in this browser."
    : state?.permission === "denied" ? "Notifications are blocked in your browser. Allow them in its settings, then reload this page."
    : "Get notified on this device."
  return (
    <Row title="Push notifications" id="browser-title" note={note}
      control={<Switch aria-labelledby="browser-title" checked={state?.on ?? false} disabled={!state || state.permission === "missing" || state.permission === "denied"} onCheckedChange={(on) => void flip(on)} />} />
  )
}

function EmailRow({ email, on: saved }: { email: string; on: boolean }) {
  const { busy, error, run } = useAction()
  const [on, setOn] = useState(saved)
  const flip = (next: boolean) => { setOn(next); run(() => setNotifyByEmail(next), { failed: () => setOn(!next) }) }
  return (
    <Row title="Email notifications" id="email-title" note={<>Sent to <span className="text-foreground">{email}</span>.</>}
      control={<Switch aria-labelledby="email-title" checked={on} disabled={busy} onCheckedChange={flip} />}>
      {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
    </Row>
  )
}
