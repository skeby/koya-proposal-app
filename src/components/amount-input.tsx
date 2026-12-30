"use client"

import { useLayoutEffect, useRef } from "react"
import { Input } from "@/components/ui/input"
import { typeAmount } from "@/lib/proposal/price"
import { cn } from "@/lib/utils"

/** A box for an amount of money: only digits, with commas while typing. `onOther` gets whatever else was typed or pasted. */
export function AmountInput({ value, onAmount, onOther, className, ...props }: Omit<React.ComponentProps<typeof Input>, "value" | "onChange"> & {
  value: string; onAmount: (amount: string) => void; onOther: (raw: string) => void
}) {
  // Commas come and go while typing, so the cursor is put back behind the same digit.
  const caret = useRef<{ box: HTMLInputElement; digits: number } | null>(null)
  useLayoutEffect(() => {
    if (!caret.current) return
    const { box, digits } = caret.current
    caret.current = null
    let i = 0
    for (let seen = 0; i < box.value.length && seen < digits; i++) if (box.value[i] !== ",") seen++
    box.setSelectionRange(i, i)
  })
  return (
    <Input {...props} inputMode="decimal" autoComplete="off" value={value} className={cn("tabular-nums", className)} onChange={(e) => {
      const box = e.target, amount = typeAmount(box.value)
      if (amount === null) return onOther(box.value)
      if (document.activeElement === box && box.selectionStart !== box.value.length) caret.current = { box, digits: box.value.slice(0, box.selectionStart ?? 0).replace(/[^\d.]/g, "").length }
      onAmount(amount)
    }} />
  )
}

/** Said under an amount box that got something else than an amount. */
export const ONLY_NUMBERS = "Only numbers here, such as 1,600,000."
