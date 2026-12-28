"use client"

import { useSyncExternalStore } from "react"

/**
 * Text that was typed but not saved, kept in this tab's memory. Moving between pages,
 * adding a file or signing in again does not lose it, and closing the tab asks first.
 * It belongs to one person: if someone else signs in on this tab, it is thrown away.
 */
const kept = new Map<string, unknown>()
let owner: string | null = null
const listeners = new Set<() => void>()
const warn = (e: BeforeUnloadEvent) => e.preventDefault()

/** Call from an effect or a click, never while rendering. */
export function keep(key: string, value: unknown | undefined) {
  if (value === undefined ? !kept.has(key) : kept.get(key) === value) return
  if (value === undefined) kept.delete(key)
  else kept.set(key, value)
  removeEventListener("beforeunload", warn)
  if (kept.size) addEventListener("beforeunload", warn)
  listeners.forEach((l) => l())
}

export const getKept = <T,>(key: string) => kept.get(key) as T | undefined
export const forgetAll = () => [...kept.keys()].forEach((key) => keep(key, undefined))
/** Called when a signed-in page opens. */
export function keepFor(person: string) {
  if (owner !== null && owner !== person) forgetAll()
  owner = person
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export const useHasKept = (key: string) => useSyncExternalStore(subscribe, () => kept.has(key), () => false)

export const inputsKey = (id: string) => `inputs:${id}`
/** A new proposal has no id yet, so the key names the person. */
export const newInputsKey = (person: string) => `inputs:new:${person}`
export const newNotesKey = (person: string) => `notes:new:${person}`
export const sectionsKey = (id: string) => `sections:${id}`
