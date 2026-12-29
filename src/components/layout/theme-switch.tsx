"use client"

import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react"
import { DropdownMenu } from "radix-ui"
import { useSyncExternalStore } from "react"
import { cn } from "@/lib/utils"
import { getTheme, onThemeChange, setTheme } from "./theme"

const options = [
  { value: "light", label: "Light", Icon: SunIcon, chosen: "rotate-90" },
  { value: "dark", label: "Dark", Icon: MoonIcon, chosen: "-rotate-[18deg]" },
  { value: "system", label: "System", Icon: MonitorIcon, chosen: "scale-110" },
] as const

/** A row for the account menu. Built on the menu's own radio items, so the keyboard and screen readers treat it as part of the menu. */
export function ThemeSwitch() {
  const theme = useSyncExternalStore(onThemeChange, getTheme, () => "dark" as const)
  return (
    <div className="flex items-center justify-between gap-4 py-1 pr-1 pl-2 text-sm">
      <span id="theme-label">Theme</span>
      <DropdownMenu.RadioGroup value={theme} aria-labelledby="theme-label"
        className="bg-muted dark:bg-background relative isolate flex rounded-full border p-0.5 [--size:2rem] [view-transition-name:theme-switch] pointer-coarse:[--size:2.5rem]"
        onKeyDown={(e) => {
          // The menu itself only listens to up and down, but these sit side by side.
          const next = e.key === "ArrowRight" ? "nextElementSibling" : e.key === "ArrowLeft" ? "previousElementSibling" : null
          const to = next && (e.target as HTMLElement)[next]
          if (to instanceof HTMLElement && to.role === "menuitemradio") to.focus()
        }}>
        <span aria-hidden className="bg-background dark:bg-accent ease-spring absolute top-0.5 left-0.5 -z-10 size-(--size) rounded-full border shadow-xs transition-transform duration-500"
          style={{ transform: `translateX(calc(var(--size) * ${options.findIndex((o) => o.value === theme)}))` }} />
        {options.map(({ value, label, Icon, chosen }) => (
          <DropdownMenu.RadioItem key={value} value={value} aria-label={label} title={label}
            onSelect={(e) => { e.preventDefault(); setTheme(value, e.currentTarget as HTMLElement) }}
            className="text-muted-foreground hover:text-foreground focus-visible:ring-ring data-[state=checked]:text-foreground grid size-(--size) cursor-pointer place-items-center rounded-full outline-hidden focus-visible:ring-2">
            <Icon className={cn("ease-spring size-4 transition-transform duration-500", value === theme && chosen)} />
          </DropdownMenu.RadioItem>
        ))}
      </DropdownMenu.RadioGroup>
    </div>
  )
}
