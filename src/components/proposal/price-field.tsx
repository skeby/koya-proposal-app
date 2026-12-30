"use client"

import { useLayoutEffect, useRef, useState } from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { CURRENCIES, MAX_TERMS, NO_PRICE, priceFields, priceProblem, readPrice, typeAmount, writePrice, type Currency, type Price, type PricePart } from "@/lib/proposal/price"
import { cn } from "@/lib/utils"

/** The amount keeps the field's own id, so a link to "Price" lands on it. */
const boxId = (id: string, part: PricePart) => (part === "amount" ? id : `${id}-${part}`)
/** The box that has to be corrected. */
export const priceBox = (id: string, value: string) => boxId(id, priceProblem(priceFields(value))?.at ?? "amount")

const beside = (words: string) => <span className="text-muted-foreground font-normal">{words}</span>

/**
 * The price as four boxes. The form still holds one line, such as "₦1,600,000, half upfront", which is what is printed.
 * The boxes are read from that line and written back to it, so there is no second copy that could differ.
 */
export function PriceField({ id, value, onChange, invalid, warn, describedBy }: {
  id: string; value: string; onChange: (value: string) => void; invalid: boolean; warn: boolean; describedBy: string
}) {
  const price = priceFields(value)
  const [refused, setRefused] = useState<PricePart | null>(null)
  const at = invalid ? priceProblem(price)?.at ?? "amount" : null
  const look = warn ? "border-warning/60 dark:border-warning/60" : undefined
  const set = (some: Partial<Price>) => { setRefused(null); onChange(writePrice({ ...price, ...some })) }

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

  function type(part: "amount" | "upTo", box: HTMLInputElement) {
    const amount = typeAmount(box.value)
    if (amount !== null) {
      if (document.activeElement === box && box.selectionStart !== box.value.length) caret.current = { box, digits: box.value.slice(0, box.selectionStart ?? 0).replace(/[^\d.]/g, "").length }
      return set({ [part]: amount })
    }
    // A whole price pasted into the box, such as "₦1.6m, half upfront", is sorted into the other boxes.
    const pasted = readPrice(box.value, price.currency)
    if (pasted && part === "amount") return set({ ...pasted, upTo: pasted.upTo || price.upTo, terms: pasted.terms || price.terms })
    if (pasted && !pasted.upTo && !pasted.terms && pasted.currency === price.currency) return set({ upTo: pasted.amount })
    setRefused(part)
  }

  const amountBox = (part: "amount" | "upTo") => (
    <Input id={boxId(id, part)} inputMode="decimal" autoComplete="off" value={price[part]} className={cn("tabular-nums", look)}
      aria-invalid={at === part || undefined} aria-describedby={describedBy} onChange={(e) => type(part, e.target)} onBlur={() => setRefused(null)} />
  )
  const { mark, code } = CURRENCIES.find((c) => c.code === price.currency) ?? CURRENCIES[0]
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-4 @md:grid-cols-[6.5rem_1fr_1fr]">
      <div className="col-span-2 grid content-start gap-2 @md:col-span-1">
        <Label htmlFor={`${id}-currency`}>Currency</Label>
        <Select value={price.currency} onValueChange={(c) => c && set({ currency: c as Currency })}>
          <SelectTrigger id={`${id}-currency`}>{mark.trim() === code ? code : `${mark} ${code}`}</SelectTrigger>
          <SelectContent>{CURRENCIES.map((c) => <SelectItem key={c.code} value={c.code}>{c.mark.trim()} {c.name}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="grid content-start gap-2"><Label htmlFor={id}>Price</Label>{amountBox("amount")}</div>
      <div className="grid content-start gap-2"><Label htmlFor={boxId(id, "upTo")}>Up to{beside("for a range")}</Label>{amountBox("upTo")}</div>
      {refused && <p role="alert" className="text-destructive col-span-full -mt-2 text-xs">Only numbers here, such as 1,600,000. Words go in the payment terms.</p>}
      <div className="col-span-full grid gap-2"><Label htmlFor={boxId(id, "terms")}>Payment terms{beside("optional")}</Label>
        <Textarea id={boxId(id, "terms")} rows={1} maxLength={MAX_TERMS} value={price.terms} className={cn("field-sizing-content min-h-9", look)}
          aria-invalid={at === "terms" || undefined} aria-describedby={describedBy} onChange={(e) => set({ terms: e.target.value })} /></div>
    </div>
  )
}
