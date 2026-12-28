"use client"

import { usePathname } from "next/navigation"
import { useState } from "react"
import { SidebarProvider } from "@/components/ui/sidebar"

/**
 * Remembers whether the sidebar is open, except inside a proposal. The editor needs
 * the width, so there it starts folded to icons and can be opened for that visit.
 */
export function SidebarFrame({ remembered, children }: { remembered: boolean; children: React.ReactNode }) {
  const inProposal = /^\/proposals\/[0-9a-f]{8}-/.test(usePathname())
  const [open, setOpen] = useState(remembered)
  const [openHere, setOpenHere] = useState(false)
  return (
    <SidebarProvider open={inProposal ? openHere : open}
      onOpenChange={(next) => {
        if (inProposal) return setOpenHere(next)
        setOpen(next)
        document.cookie = `koya_sidebar=${next}; path=/; max-age=31536000; samesite=lax`
      }}
      style={{ "--sidebar-width": "calc(var(--spacing) * 60)", "--header-height": "calc(var(--spacing) * 13)" } as React.CSSProperties}>
      {children}
    </SidebarProvider>
  )
}
