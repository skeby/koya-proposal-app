/**
 * The buttons that save a page. The bar reaches from edge to edge, stays in view while the page scrolls, and is the last thing on it, so
 * nothing ever shows below it. For that, the element around it has to end where the page ends: everything else on the page goes before it.
 */
export const SaveBar = ({ children }: { children: React.ReactNode }) => (
  <div data-slot="save-bar" className="bg-background/95 sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-2 border-t px-4 py-3 backdrop-blur md:rounded-b-xl lg:-mx-6 lg:px-6">{children}</div>
)
