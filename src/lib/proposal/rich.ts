import { parseText, type Run } from "./document"

/**
 * Between the text of a section, as it is saved, and what the editor shows. Saved text keeps its three marks ("### ", "- "
 * and **bold**), so the AI, the checks, the history and the PDF do not know that there is an editor.
 */
export type Node = { type: string; attrs?: Record<string, unknown>; marks?: { type: string }[]; text?: string; content?: Node[] }

const inline = (runs: Run[]): Node[] => runs.filter((r) => r.text).map((r) => ({ type: "text", text: r.text, ...(r.bold && { marks: [{ type: "bold" }] }) }))
const paragraph = (runs: Run[]): Node => ({ type: "paragraph", content: inline(runs) })

export function toEditor(text: string): Node {
  const content = parseText(text).flatMap((b): Node[] =>
    b.type === "heading" ? [{ type: "heading", attrs: { level: 3 }, content: inline([{ text: b.text }]) }]
    : b.type === "list" ? [{ type: "bulletList", content: b.items.map((runs) => ({ type: "listItem", content: [paragraph(runs)] })) }]
    : b.type === "paragraph" ? [paragraph(b.runs)] : [])
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] }
}

/** One line of text. Spaces at the ends of bold words go outside the stars, and stars inside would end the bold too early. */
function line(node: Node): string {
  const parts: Run[] = []
  for (const { text = "", marks } of node.content ?? []) {
    const bold = marks?.some((m) => m.type === "bold") ?? false, last = parts.at(-1)
    if (last && !!last.bold === bold) last.text += text
    else parts.push({ text, bold })
  }
  return parts.map(({ text, bold }) => {
    if (!bold) return text
    const [, before, words, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text.replace(/\*/g, ""))!
    return words ? `${before}**${words}**${after}` : before
  }).join("").replace(/\s*\n\s*/g, " ").trim()
}

export function fromEditor(doc: Node): string {
  let text = ""
  let above = ""
  const add = (block: string, type: string) => {
    if (!block) return
    // A subheading stands directly above its text, as the AI writes it.
    text += (text && (above === "heading" ? "\n" : "\n\n")) + block
    above = type
  }
  for (const node of doc.content ?? []) {
    if (node.type === "bulletList") add((node.content ?? []).map((item) => (item.content ?? []).map(line).filter(Boolean).join(" ")).filter(Boolean).map((l) => `- ${l}`).join("\n"), "list")
    else if (node.type === "heading") { const l = line(node).replace(/\*\*/g, ""); add(l && `### ${l}`, "heading") }
    else add(line(node), "paragraph")
  }
  return text
}

/** The same text the way the editor writes it. Two texts that look the same come out equal, whatever the empty lines. */
export const tidy = (text: string) => fromEditor(toEditor(text))
