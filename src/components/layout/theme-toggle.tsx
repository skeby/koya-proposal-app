"use client"

import { MoonIcon, SunIcon } from "lucide-react"
import { flushSync } from "react-dom"
import { Button } from "@/components/ui/button"

function apply(dark: boolean) {
  const root = document.documentElement
  root.classList.toggle("dark", dark)
  root.style.colorScheme = dark ? "dark" : "light"
  try {
    localStorage.setItem("koya-proposals-theme", dark ? "dark" : "light")
  } catch {
    // Private windows can refuse storage. The switch still works for this visit.
  }
}

export function ThemeToggle() {
  function toggle(event: React.MouseEvent<HTMLButtonElement>) {
    const dark = !document.documentElement.classList.contains("dark")
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches
    if (!document.startViewTransition || still) return apply(dark)
    const box = event.currentTarget.getBoundingClientRect()
    const x = box.left + box.width / 2
    const y = box.top + box.height / 2
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
    document.startViewTransition(() => flushSync(() => apply(dark))).ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 450, easing: "ease-in-out", pseudoElement: "::view-transition-new(root)" }
      )
    }).catch(() => {})
  }
  return (
    <Button variant="ghost" size="icon" className="size-8" onClick={toggle} aria-label="Switch between light and dark">
      <SunIcon className="hidden dark:block" />
      <MoonIcon className="dark:hidden" />
    </Button>
  )
}
