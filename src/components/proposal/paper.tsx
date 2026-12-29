import { CircleDashedIcon } from "lucide-react"
import type { Block, ProposalDoc, Run } from "@/lib/proposal/document"
import type { SectionKey } from "@/lib/proposal/fields"
import { cn } from "@/lib/utils"

const Runs = ({ runs }: { runs: Run[] }) => <>{runs.map((r, i) => (r.bold ? <strong key={i} className="font-semibold">{r.text}</strong> : r.text))}</>

function DocBlock({ block }: { block: Block }) {
  switch (block.type) {
    case "heading": return <h3 dir="auto" className="mt-5 mb-1.5 font-semibold">{block.text}</h3>
    case "paragraph": return <p dir="auto" className="my-3 leading-relaxed"><Runs runs={block.runs} /></p>
    case "list": return <ul className="my-3 list-disc space-y-1.5 leading-relaxed">{block.items.map((r, i) => <li key={i} dir="auto" className="ms-5"><Runs runs={r} /></li>)}</ul>
    case "fact": return (
      <div className="bg-muted my-3 rounded-lg px-4 py-3">
        <div className="text-muted-foreground text-xs">{block.label}</div>
        <div dir="auto" className="font-semibold whitespace-pre-line">{block.value}</div>
      </div>
    )
    case "gap": return (
      <div className="border-warning text-warning my-3 flex items-center gap-2 rounded-lg border border-dashed px-4 py-3 text-sm font-medium">
        <CircleDashedIcon className="size-4 shrink-0" aria-hidden />To confirm: {block.label.toLowerCase()}
      </div>
    )
  }
}

/** The proposal as the client sees it. `active` marks the section being edited. dir="auto" lets a paragraph in Arabic run from right to left. */
export function Paper({ doc, active, className }: { doc: ProposalDoc; active?: SectionKey | null; className?: string }) {
  return (
    <article className={cn("paper text-[15px] [overflow-wrap:anywhere]", className)}>
      <h1 className="text-2xl leading-tight font-semibold tracking-tight text-balance sm:text-3xl">{doc.title}</h1>
      <dl className="my-6 grid gap-4 border-y py-4 text-sm sm:grid-cols-3">
        {doc.facts.map((f) => (
          <div key={f.label} className="min-w-0">
            <dt className="text-muted-foreground text-xs">{f.label}</dt>
            <dd className={cn("mt-0.5", !f.value && "text-warning font-medium")}>{f.value ?? "To confirm"}</dd>
          </div>
        ))}
      </dl>
      {doc.sections.map((s) => (
        <section key={s.key} id={`doc-${s.key}`}
          className={cn("mt-8 scroll-mt-24", active === s.key && "ring-foreground/15 rounded-md ring-2 ring-offset-8 ring-offset-white")}>
          <h2 className="text-lg font-semibold tracking-tight">{s.number}. {s.title}</h2>
          {s.blocks.map((b, i) => <DocBlock key={i} block={b} />)}
          {!s.written && <p className="text-muted-foreground my-3 text-sm italic">Not written yet.</p>}
        </section>
      ))}
      <footer className="mt-10 leading-relaxed"><p>Warm regards,</p>{doc.signature.map((l) => <p key={l}>{l}</p>)}</footer>
    </article>
  )
}
