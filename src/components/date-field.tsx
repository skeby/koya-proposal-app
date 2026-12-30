"use client"

import { CalendarIcon } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { formatDate } from "@/lib/proposal/document"
import { cn } from "@/lib/utils"

/** Dates are kept as yyyy-mm-dd text. Reading and writing them by their parts means no time zone can move the day. */
const toDate = (value: string) => {
  const [y, m, d] = value.split("-").map(Number)
  return new Date(y, m - 1, d)
}
const toText = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, "0")).join("-")

/** The shadcn date picker: a button with the date written out, and a calendar. */
export function DateField({ id, value, today, onChange, className, ...props }: {
  id: string; value: string; today: string; onChange: (value: string) => void; className?: string; "aria-describedby"?: string; "aria-invalid"?: boolean
}) {
  const [open, setOpen] = useState(false)
  const picked = value ? toDate(value) : undefined
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button id={id} type="button" variant="outline" aria-label={`Date of call: ${value ? formatDate(value) : "not chosen"}`} className={cn("dark:bg-input/30 w-full justify-between bg-transparent px-3 font-normal", !value && "text-muted-foreground", className)} {...props}>
          {value ? formatDate(value) : "Choose a date"}<CalendarIcon className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0">
        <Calendar mode="single" required autoFocus selected={picked} defaultMonth={picked ?? toDate(today)} today={toDate(today)} disabled={{ after: toDate(today) }}
          onSelect={(date) => { onChange(toText(date)); setOpen(false) }} />
      </PopoverContent>
    </Popover>
  )
}
