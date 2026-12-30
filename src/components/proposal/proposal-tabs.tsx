"use client"

import { useSwitch } from "@/components/switch"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { FILTERS, listPath, type Show } from "@/lib/proposal/filters"

/** The filters above the proposals, with how many there are under each. The chosen one is in the address, so Back returns to the same place. A search stays when the filter changes. */
export function ProposalTabs({ show, text, counts }: { show: Show; text: string; counts: Record<Show, number> }) {
  const { to, go } = useSwitch()
  // The new tab is marked at once, while the server still looks up its rows. A page link keeps the tab that is open.
  const chosen = FILTERS.find((f) => to === listPath(f.key, text))?.key ?? show
  return (
    <div className="-mx-4 w-[calc(100%+2rem)] overflow-x-auto px-4 lg:mx-0 lg:w-auto lg:px-0">
      {/* Arrow keys move between the tabs, and Enter or space opens one, so that not every tab on the way is loaded. */}
      <Tabs value={chosen} activationMode="manual" onValueChange={(key) => go?.(listPath(key as Show, text))}>
        <TabsList>
          {FILTERS.map((f) => <TabsTrigger key={f.key} value={f.key}><span className="flex items-baseline gap-1.5">{f.label}<span className="text-muted-foreground text-xs">{counts[f.key].toLocaleString("en")}</span></span></TabsTrigger>)}
        </TabsList>
      </Tabs>
    </div>
  )
}
