"use client"

import { useEffect, useRef, useState } from "react"
import { getKept, keep } from "@/components/unsaved"
import { FIELDS, type FieldKey } from "@/lib/proposal/fields"
import type { Intake } from "@/lib/types"

/** The eleven fields as they are being typed, kept in the tab until they are saved. */
export function useIntake({ start, memory, readOnly = false }: { start: Intake; memory: string; readOnly?: boolean }) {
  const [values, setValues] = useState<Intake>(() => (readOnly ? start : { ...start, ...getKept<Partial<Intake>>(memory) }))
  // Only the changed fields are kept, so a value saved in another tab is not undone.
  const changed = Object.fromEntries(FIELDS.filter((f) => values[f.key] !== start[f.key]).map((f) => [f.key, values[f.key]]))
  const dirty = !readOnly && Object.keys(changed).length > 0
  const typed = JSON.stringify(changed)
  useEffect(() => keep(memory, dirty ? JSON.parse(typed) : undefined), [memory, dirty, typed])
  // What is in the form right now, for work that started a while ago.
  const latest = useRef(values)
  useEffect(() => { latest.current = values }, [values])

  return {
    values, start, dirty, latest,
    set: (key: FieldKey, value: string) => setValues((v) => ({ ...v, [key]: value })),
    merge: (some: Partial<Intake>) => setValues((v) => ({ ...v, ...some })),
    reset: () => setValues(start),
    /** After a save: the form shows what was stored, and nothing is kept any more. */
    saved: (stored?: Intake) => { if (stored) setValues(stored); keep(memory, undefined) },
  }
}
