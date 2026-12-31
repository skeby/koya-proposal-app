import { Pagination, PaginationContent, PaginationEllipsis, PaginationLink, PaginationNext, PaginationPrevious } from "@/components/ui/pagination"
import { PAGE_SIZE, pageLinks } from "@/lib/pages"

/** "21 to 40 of 134" and the page links. The page is in the address, so Back and shared links work. */
export function Pager({ page, total, path, keep = {}, size = PAGE_SIZE }: { page: number; total: number; path: string; keep?: Record<string, string>; size?: number }) {
  const pages = Math.ceil(total / size)
  if (pages <= 1) return null
  const to = (n: number) => {
    const query = new URLSearchParams({ ...keep, ...(n > 1 && { page: String(n) }) }).toString()
    return query ? `${path}?${query}` : path
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-muted-foreground text-sm tabular-nums">{(page - 1) * size + 1} to {Math.min(page * size, total)} of {total}</p>
      <Pagination>
        <PaginationContent>
          {page > 1 && <li><PaginationPrevious href={to(page - 1)} /></li>}
          {pageLinks(page, pages).map((n, i) => (
            <li key={n ?? `gap-${i}`} className="max-sm:hidden">{n ? <PaginationLink href={to(n)} isActive={n === page} aria-label={`Page ${n}`}>{n}</PaginationLink> : <PaginationEllipsis />}</li>
          ))}
          {page < pages && <li><PaginationNext href={to(page + 1)} /></li>}
        </PaginationContent>
      </Pagination>
    </div>
  )
}
