"use client"

import { ContactRoundIcon } from "lucide-react"
import { useState } from "react"
import { SearchList, TwoLines } from "@/components/search-list"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { askClients, type ClientPage } from "@/lib/clients"
import type { Client } from "@/lib/types"

/** A search list of saved clients. Choosing one hands it back; it does not save anything. */
export function ClientPicker({ first, onPick }: { first: ClientPage; onPick: (client: Client) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><Button type="button" size="sm" variant="outline"><ContactRoundIcon />Saved clients</Button></PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] p-0" aria-label="Saved clients">
        <SearchList first={first} ask={askClients} placeholder="Search by company, name or email" words={["client", "clients", "No saved client matches.", "No clients yet."]}
          row={(c) => <TwoLines name={c.company_name} below={`${c.client_name}, ${c.email}`} />} onPick={(c) => { onPick(c); setOpen(false) }} />
      </PopoverContent>
    </Popover>
  )
}
