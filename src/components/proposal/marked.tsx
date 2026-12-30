import { marked } from "@/lib/proposal/quote"

/** A text with the words that a warning is about marked in it. */
export const Marked = ({ text, quotes }: { text: string; quotes: string[] }) =>
  marked(text, quotes).map((p, i) => (p.mark ? <mark key={i} className="bg-warning/25 text-foreground rounded-xs px-0.5">{p.text}</mark> : p.text))
