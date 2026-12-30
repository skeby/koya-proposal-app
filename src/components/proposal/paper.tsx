import { CircleDashedIcon } from "lucide-react"
import { canTighten, parseText, type Block, type ProposalDoc, type Run } from "@/lib/proposal/document"
import type { SectionKey } from "@/lib/proposal/fields"
import { cn } from "@/lib/utils"

const Runs = ({ runs }: { runs: Run[] }) => <>{runs.map((r, i) => (r.bold ? <strong key={i} className="font-semibold">{r.text}</strong> : r.text))}</>

/** Browsers leave out background colours when they print, so on paper the dark and grey boxes get a line around them instead. */
function DocBlock({ block }: { block: Block }) {
  switch (block.type) {
    case "heading": return <h3 dir="auto" className="mt-5 mb-2 font-semibold first:mt-0">{block.text}</h3>
    case "paragraph": return <p dir="auto" className="my-2.5 leading-relaxed first:mt-0"><Runs runs={block.runs} /></p>
    case "list": return <ul className="my-2.5 list-disc space-y-1.5 leading-relaxed first:mt-0">{block.items.map((r, i) => <li key={i} dir="auto" className="ms-5"><Runs runs={r} /></li>)}</ul>
    case "cards": return (
      <ul className="my-3 grid gap-2.5 first:mt-0 @xl:grid-cols-2">
        {block.items.map((c, i) => (
          <li key={i} className="bg-muted rounded-lg px-4 py-3.5 text-sm break-inside-avoid last:odd:col-span-full print:border">
            <h4 dir="auto" className="mb-0.5 font-semibold">{c.name}</h4><p dir="auto" className="text-foreground/80"><Runs runs={c.runs} /></p>
          </li>
        ))}
      </ul>
    )
    case "fact": return (
      <div className="bg-foreground text-background print:text-foreground my-3.5 rounded-lg px-5 py-4.5 break-inside-avoid first:mt-0 print:border print:bg-transparent">
        <div className="text-xs opacity-75">{block.label}</div>
        <div dir="auto" className={cn("mt-0.5 font-semibold whitespace-pre-line", block.value.length > 120 ? "text-[15px]" : "text-lg leading-snug")}>{block.value}</div>
      </div>
    )
    case "gap": return (
      <div className="border-warning/60 text-warning my-3 flex items-center gap-2 rounded-lg border border-dashed px-4 py-3 text-sm font-medium first:mt-0">
        <CircleDashedIcon className="size-4 shrink-0" aria-hidden />To confirm: {block.label.toLowerCase()}
      </div>
    )
  }
}

/** The text of one section, for its history. */
export const TextBlocks = ({ text }: { text: string }) => <>{parseText(text).map((b, i) => <DocBlock key={i} block={b} />)}</>

/**
 * The proposal as the client sees it: a cover panel, then each title beside its text. It looks at its own width, not the
 * screen's, because the editor shows it in half a page. `active` marks the section being edited, `action` sits in the
 * cover. dir="auto" lets a paragraph in Arabic run from right to left.
 */
export function Paper({ doc, active, action, className }: { doc: ProposalDoc; active?: SectionKey | null; action?: React.ReactNode; className?: string }) {
  return (
    <article className={cn("paper @container text-[15px] [overflow-wrap:anywhere]", className)}>
      <header className="bg-muted px-5 pt-6 pb-7 @xl:px-10 @xl:pt-9 @xl:pb-9 print:border-b">
        <div className="flex min-h-8 items-center justify-between gap-4"><span className="text-[17px] font-bold tracking-tight">Koya Talent</span>{action}</div>
        <h1 dir="auto" className={cn("mt-12 mb-7 max-w-[15em] text-3xl leading-[1.12] font-semibold text-balance @xl:mt-18 @xl:mb-8 @xl:text-[42px]", canTighten(doc.title) && "tracking-[-0.035em]")}>{doc.title}</h1>
        <dl className="flex flex-wrap gap-x-10 gap-y-3 text-sm">
          {doc.facts.map((f) => (
            <div key={f.label} className="min-w-0">
              <dt className="text-muted-foreground text-xs">{f.label}</dt>
              <dd dir="auto" className={cn("font-semibold", !f.value && "text-warning")}>{f.value ?? "To confirm"}</dd>
            </div>
          ))}
        </dl>
      </header>
      <div className="px-5 pb-10 @xl:px-10 @xl:pb-14">
        {doc.sections.map((s) => (
          <section key={s.key} id={`doc-${s.key}`} className={cn("grid scroll-mt-40 lg:scroll-mt-28 gap-x-7 gap-y-2.5 border-b py-7 @xl:grid-cols-[10rem_minmax(0,1fr)]", active === s.key && "ring-foreground/15 rounded-md ring-2 ring-offset-8 ring-offset-white")}>
            <h2 className="text-[17px] leading-snug font-semibold tracking-tight">{s.title}</h2>
            <div className="min-w-0">
              {s.blocks.map((b, i) => <DocBlock key={i} block={b} />)}
              {!s.written && <p className="text-muted-foreground my-2.5 text-sm italic first:mt-0">Not written yet.</p>}
            </div>
          </section>
        ))}
        <footer className="pt-7 leading-relaxed break-inside-avoid @xl:pl-[11.75rem]"><p className="mb-2">Warm regards,</p>{doc.signature.map((l, i) => <p key={l} className={i === 0 ? "font-semibold" : ""}>{l}</p>)}</footer>
      </div>
    </article>
  )
}
