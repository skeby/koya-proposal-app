"use client"

import { useState } from "react"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { HEAD } from "@/components/dashboard/card"
import { cn } from "@/lib/utils"

export type Group = { title: string; count: number; tone?: string; link: React.ReactNode; rows: React.ReactNode }

/**
 * What needs this person, and what they only follow. One list at a time, with the others as tabs in the bar of the card, so its rows stay
 * level with those of the card beside it. It opens on the first list with something in it, until the person picks one.
 */
export function Work({ groups }: { groups: Group[] }) {
  const [picked, setPicked] = useState<string | null>(null)
  // A list disappears once it is empty, so the one that was picked may be gone after a refresh.
  const open = groups.find((g) => g.title === picked) ?? groups.find((g) => g.count) ?? groups[0]
  return (
    <Tabs value={open.title} onValueChange={setPicked} className="flex-1 gap-0">
      <div className={HEAD}>
        <TabsList variant="line" aria-label="Your work" className="h-full! min-w-0 justify-start gap-5 overflow-x-auto overflow-y-hidden rounded-none p-0 [scrollbar-width:none]">
          {groups.map((g) => (
            <TabsTrigger key={g.title} value={g.title} className={cn("text-muted-foreground h-full flex-none items-baseline gap-2 rounded-none border-0 px-0 py-3 text-base leading-6 group-data-[orientation=horizontal]/tabs:after:bottom-0", groups.length === 1 && "after:hidden")}>
              {g.title}<span className={cn("text-sm font-normal", g.tone ?? "text-muted-foreground")}>{g.count.toLocaleString("en")}</span>
            </TabsTrigger>
          ))}
        </TabsList>
        <span className={cn("text-muted-foreground text-sm whitespace-nowrap", groups.length > 1 && "@max-lg:hidden")}>{open.link}</span>
      </div>
      {groups.map((g) => <TabsContent key={g.title} value={g.title} className="flex flex-col focus-visible:outline-2">{g.rows}</TabsContent>)}
    </Tabs>
  )
}
