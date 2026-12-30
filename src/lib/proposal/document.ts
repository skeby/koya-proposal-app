import { FIELD_LABEL, isBlank, SECTION_NEEDS, SECTIONS, type FieldKey, type SectionKey } from "./fields"
import type { Content } from "@/lib/types"

/**
 * Turns the inputs and section text into one structure. The live preview, the
 * client page and the PDF all draw this same structure, so they cannot disagree.
 * Names, date, timeline and price are placed here, from the form, never by Claude.
 */
export type Run = { text: string; bold?: boolean }
export type Card = { name: string; runs: Run[] }
export type Block =
  | { type: "paragraph"; runs: Run[] }
  | { type: "heading"; text: string }
  | { type: "list"; items: Run[][] }
  /** A list where every item starts with a bold name, such as the deliverables. Drawn as small cards. */
  | { type: "cards"; items: Card[] }
  | { type: "fact"; label: string; value: string }
  | { type: "gap"; field: FieldKey; label: string }

export type DocSection = { key: SectionKey; title: string; blocks: Block[]; written: boolean }
export type ProposalDoc = {
  title: string
  facts: { label: string; value: string | null }[]
  sections: DocSection[]
  signature: string[]
}

export function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number)
  if (!y || !m || !d) return iso
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(y, m - 1, d)))
}

function parseRuns(line: string): Run[] {
  return line.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((part) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? { text: part.slice(2, -2), bold: true } : { text: part }
  )
}

/** Section text uses three marks only: "### " headings, "- " lists and **bold**. */
export function parseText(source: string): Block[] {
  const blocks: Block[] = []
  let paragraph: string[] = []
  const flush = () => {
    if (paragraph.length) blocks.push({ type: "paragraph", runs: parseRuns(paragraph.join(" ")) })
    paragraph = []
  }
  for (const raw of source.split("\n")) {
    const line = raw.trim()
    const heading = /^#{1,6}\s+(.+)$/.exec(line)
    const item = /^(?:[-*•]|\d+[.)])\s+(.+)$/.exec(line)
    if (!line) flush()
    else if (heading) {
      flush()
      blocks.push({ type: "heading", text: heading[1].replace(/\*\*/g, "") })
    } else if (item) {
      flush()
      const last = blocks.at(-1)
      if (last?.type === "list") last.items.push(parseRuns(item[1]))
      else blocks.push({ type: "list", items: [parseRuns(item[1])] })
    } else paragraph.push(line)
  }
  flush()
  return blocks
}

/** "**Phones first:** each branch has…" becomes a name and a text that starts with a capital, so it reads well without the colon. */
function cardOf([first, ...rest]: Run[]): Card | null {
  if (!first?.bold || first.text.length > 60) return null
  const [next, ...more] = rest
  if (!next || next.bold) return null
  // Only a colon or a dash between two spaces is taken away. In "**Early payment:** -10%" the minus belongs to the number.
  const colon = /\s*:\s*$/.test(first.text), name = first.text.replace(/\s*:\s*$/, "").trim()
  const text = next.text.replace(/^\s*(?::\s*|[\u2013-]\s+)?/u, "")
  // "**Acme** will test it" is a sentence, not a name with a text.
  if (!name || !text || (!colon && !/^\s*(?::|[\u2013-]\s)/u.test(next.text))) return null
  // Only an ordinary word gets a capital, not "iPhone" or "example.com".
  return { name, runs: [{ ...next, text: text.replace(/^\p{Ll}(?=\p{Ll}*(?:[\s,;:'\u2019-]|$))/u, (c) => c.toLocaleUpperCase("en")) }, ...more] }
}

/** Only when every item has a name: half a list in cards would look like a mistake. */
function asCards(block: Block): Block {
  if (block.type !== "list" || block.items.length < 2) return block
  const cards = block.items.map(cardOf)
  return cards.every((c) => c !== null) ? { type: "cards", items: cards } : block
}

/** Arabic joins its letters and Chinese fills a square, so spacing letters closer together would break both. */
export const canTighten = (text: string) => !/[^\P{L}\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]/u.test(text)

const FACTS: Partial<Record<SectionKey, { field: FieldKey; label: string }>> = {
  timeline: { field: "proposed_timeline", label: "Estimated timeline" },
  pricing: { field: "estimated_pricing", label: "Estimated price" },
}

export function buildDocument({ intake, sections }: Content): ProposalDoc {
  return {
    title: `Proposal for ${intake.company_name || "the client"}`,
    facts: [
      { label: "Prepared for", value: intake.client_name || null },
      { label: "Prepared by", value: intake.salesperson_name ? `${intake.salesperson_name}, Koya Talent` : null },
      { label: "Date", value: intake.date_of_call ? formatDate(intake.date_of_call) : null },
    ],
    sections: SECTIONS.map(({ key, title }) => {
      const blocks: Block[] = []
      const fact = FACTS[key]
      if (fact && !isBlank(intake[fact.field])) {
        blocks.push({ type: "fact", label: fact.label, value: intake[fact.field].trim() })
      }
      for (const field of SECTION_NEEDS[key] ?? []) {
        if (isBlank(intake[field])) blocks.push({ type: "gap", field, label: FIELD_LABEL[field] })
      }
      const text = sections[key] ?? ""
      blocks.push(...parseText(text).map(asCards))
      return { key, title, blocks, written: !isBlank(text) }
    }),
    signature: [intake.salesperson_name, "Koya Talent"].filter(Boolean),
  }
}

/** Fields that must be filled before the proposal can go for approval. */
export function missingFields(intake: Content["intake"]): FieldKey[] {
  return (Object.keys(FIELD_LABEL) as FieldKey[]).filter((k) => isBlank(intake[k]))
}
