"use client"

import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { useEffect, useState } from "react"

/** A confirmation before something with consequences. Stays open until the action finishes. */
export function Confirm({ trigger, title, description, action, busy, disabled, error, danger, onConfirm, children }: {
  trigger: React.ReactNode; title: string; description: React.ReactNode; action: string
  busy: boolean; disabled?: boolean
  /** Why the last try failed. A toast alone goes away before some people have read it. */
  error?: string | null
  /** For something that cannot be undone. */
  danger?: boolean
  onConfirm: (close: () => void) => void; children?: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  // An error from before the dialog was opened says nothing about this time.
  const [old, setOld] = useState(false)
  useEffect(() => { if (busy) setOld(false) }, [busy])
  return (
    <AlertDialog open={open} onOpenChange={(o) => { if (busy) return; setOpen(o); setOld(true) }}>
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      {/* If there is something to type, start there and not on Cancel. */}
      <AlertDialogContent onOpenAutoFocus={(e) => {
        const field = (e.currentTarget as HTMLElement).querySelector("textarea")
        if (field) { e.preventDefault(); field.focus() }
      }}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription asChild><div>{description}</div></AlertDialogDescription>
        </AlertDialogHeader>
        {error && !old && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        {children}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <Button variant={danger ? "destructive" : "default"} disabled={busy || disabled} onClick={() => onConfirm(() => setOpen(false))}>{busy && <Spinner />}{action}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
