import { formatDate } from "@/lib/proposal/document"
import { FIELDS, SECTION_TITLE, isBlank } from "@/lib/proposal/fields"
import type { SectionCheck } from "@/lib/proposal/review"
import type { Material, Proposal } from "@/lib/types"

/** What the approver compares the proposal with. */
export function InputsSummary({ proposal, materials, checks }: { proposal: Proposal; materials: Material[]; checks: SectionCheck[] }) {
  const flagged = checks.filter((c) => c.warnings.length || c.stale)
  const check = proposal.input_check?.inputs_hash === proposal.inputs_hash ? proposal.input_check : null
  return (
    <div className="grid gap-6 pt-2 text-sm">
      {!check && <p className="text-warning rounded-lg border p-4">The input check has not run on these inputs. Compare the material with the form yourself.</p>}
      {check?.instructions_in_material && <p className="text-warning rounded-lg border p-4">Some of the material reads like commands to an AI. Claude was told to ignore them.</p>}
      {(flagged.length > 0 || Boolean(check?.conflicts.length)) && (
        <section className="grid gap-2 rounded-lg border p-4">
          <h2 className="text-warning font-semibold">Points to check</h2>
          <p className="text-muted-foreground">The salesperson confirmed these are right.</p>
          <ul className="grid gap-1">
            {flagged.flatMap((c) => [
              ...c.warnings.map((w) => <li key={c.key + w.text}>{SECTION_TITLE[c.key]}: “{w.text}”. {w.reason}</li>),
              ...(c.stale ? [<li key={c.key}>{SECTION_TITLE[c.key]}: the inputs changed after this was written.</li>] : []),
            ])}
            {check?.conflicts.map((c, i) => <li key={i}>{c.topic}: the form says “{c.form_says}”, the material says “{c.material_says}”.</li>)}
          </ul>
        </section>
      )}
      <dl className="grid gap-4">
        {FIELDS.map((f) => (
          <div key={f.key}><dt className="text-muted-foreground text-xs">{f.label}</dt>
            <dd className="mt-0.5 [overflow-wrap:anywhere] whitespace-pre-line">{isBlank(proposal.intake[f.key]) ? "Not filled in" : f.key === "date_of_call" ? formatDate(proposal.intake[f.key]) : proposal.intake[f.key]}</dd></div>
        ))}
      </dl>
      {materials.map((m) => (
        <details key={m.id} className="rounded-lg border p-3"><summary className="cursor-pointer font-medium">{m.name}</summary>
          <pre className="text-muted-foreground mt-3 max-h-72 overflow-auto font-sans text-xs break-words whitespace-pre-wrap">{m.content}</pre></details>
      ))}
    </div>
  )
}
