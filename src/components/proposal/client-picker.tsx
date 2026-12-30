"use client"

import { ContactRoundIcon } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import type { Client } from "@/lib/types"

/** A search list of saved clients. Choosing one hands it back; it does not save anything. */
export function ClientPicker({ clients, onPick }: { clients: Client[]; onPick: (client: Client) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><Button type="button" size="sm" variant="outline"><ContactRoundIcon />Saved clients</Button></PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] p-0" aria-label="Saved clients">
        <Command>
          <CommandInput placeholder="Search by company, name or email" />
          <CommandList>
            <CommandEmpty>No saved client matches.</CommandEmpty>
            {clients.map((c) => (
              <CommandItem key={c.id} value={c.id} keywords={[c.company_name, c.client_name, c.email]} onSelect={() => { onPick(c); setOpen(false) }}>
                <span className="grid min-w-0"><span className="truncate font-medium">{c.company_name}</span><span className="text-muted-foreground truncate text-xs">{c.client_name}, {c.email}</span></span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
