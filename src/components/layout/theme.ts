import { flushSync } from "react-dom"
import { THEME_KEY } from "./theme-script"

/** System means the same as the device. */
export type Theme = "light" | "dark" | "system"

const device = () => matchMedia("(prefers-color-scheme: dark)")
const isDark = (theme: Theme) => (theme === "system" ? device().matches : theme === "dark")
const listeners = new Set<() => void>()
/** Private windows can refuse storage. The switch then still works for this visit. */
let thisVisit: Theme = "dark"

export function getTheme(): Theme {
  try {
    const saved = localStorage.getItem(THEME_KEY)
    if (saved === "light" || saved === "dark" || saved === "system") return saved
  } catch {}
  return thisVisit
}

function paint() {
  const dark = isDark(getTheme()), root = document.documentElement
  root.classList.toggle("dark", dark)
  root.style.colorScheme = dark ? "dark" : "light"
  listeners.forEach((tell) => tell())
}

export function onThemeChange(tell: () => void) {
  listeners.add(tell)
  return () => void listeners.delete(tell)
}

/** Follows the device while System is chosen, and a choice made in another tab. */
export function watchTheme() {
  const query = device()
  const other = (e: StorageEvent) => { if (e.key === THEME_KEY || e.key === null) paint() }
  query.addEventListener("change", paint)
  addEventListener("storage", other)
  return () => { query.removeEventListener("change", paint); removeEventListener("storage", other) }
}

/** Saves the choice. If the colours change, the new ones open as a circle from the button that was pressed. */
export function setTheme(theme: Theme, button: HTMLElement) {
  const change = () => {
    thisVisit = theme
    try { localStorage.setItem(THEME_KEY, theme) } catch {}
    paint()
  }
  const same = isDark(theme) === document.documentElement.classList.contains("dark")
  if (same || !document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return change()

  const box = button.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
  document.startViewTransition(() => flushSync(change)).ready.then(() => {
    document.documentElement.animate(
      { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 550, easing: "cubic-bezier(.4,0,.2,1)", pseudoElement: "::view-transition-new(root)" }
    )
  }).catch(() => {}) // The browser skips it when the tab is hidden or the switch is pressed again. The colours have changed either way.
}
