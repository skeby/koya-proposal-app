import * as React from "react"
import { SwitchLink } from "@/components/switch"
import { ChevronLeftIcon, ChevronRightIcon, MoreHorizontalIcon } from "lucide-react"

import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"

function Pagination({ className, ...props }: React.ComponentProps<"nav">) {
  return <nav aria-label="Pages" data-slot="pagination" className={cn("flex", className)} {...props} />
}

function PaginationContent({ className, ...props }: React.ComponentProps<"ul">) {
  return <ul data-slot="pagination-content" className={cn("flex flex-row items-center gap-1", className)} {...props} />
}

function PaginationLink({ className, isActive, ...props }: { isActive?: boolean } & Omit<React.ComponentProps<typeof SwitchLink>, "on">) {
  return (
    <SwitchLink
      on={Boolean(isActive)}
      data-slot="pagination-link"
      className={cn(buttonVariants({ variant: isActive ? "outline" : "ghost", size: "sm" }), "min-w-8 px-2 tabular-nums", className)}
      {...props}
    />
  )
}

function PaginationPrevious({ className, ...props }: React.ComponentProps<typeof PaginationLink>) {
  return <PaginationLink rel="prev" className={cn("gap-1 px-2.5", className)} {...props}><ChevronLeftIcon />Previous</PaginationLink>
}

function PaginationNext({ className, ...props }: React.ComponentProps<typeof PaginationLink>) {
  return <PaginationLink rel="next" className={cn("gap-1 px-2.5", className)} {...props}>Next<ChevronRightIcon /></PaginationLink>
}

function PaginationEllipsis({ className, ...props }: React.ComponentProps<"span">) {
  return <span aria-hidden data-slot="pagination-ellipsis" className={cn("flex size-8 items-center justify-center", className)} {...props}><MoreHorizontalIcon className="size-4" /></span>
}

export { Pagination, PaginationContent, PaginationEllipsis, PaginationLink, PaginationNext, PaginationPrevious }
