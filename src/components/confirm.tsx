"use client"

import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { useState } from "react"

/** A confirmation before something with consequences. Stays open until the action finishes. */
export function Confirm({ trigger, title, description, action, busy, disabled, onConfirm, children }: {
  trigger: React.ReactNode; title: string; description: React.ReactNode; action: string
  busy: boolean; disabled?: boolean; onConfirm: (close: () => void) => void; children?: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <AlertDialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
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
        {children}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <Button disabled={busy || disabled} onClick={() => onConfirm(() => setOpen(false))}>{busy && <Spinner />}{action}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
