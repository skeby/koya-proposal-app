"use client"

import { useSyncExternalStore } from "react"

/**
 * Text that was typed but not saved, kept in this tab's memory. Moving between pages,
 * or adding a file, does not lose it, and closing the tab asks first.
 */
const kept = new Map<string, unknown>()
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

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export const useHasKept = (key: string) => useSyncExternalStore(subscribe, () => kept.has(key), () => false)

export const inputsKey = (id: string | undefined) => `inputs:${id ?? "new"}`
export const sectionsKey = (id: string) => `sections:${id}`
