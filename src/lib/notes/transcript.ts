/**
 * Call transcripts exported by Zoom, Meet, Teams and others as .vtt or .srt are mostly
 * time codes. This keeps who said what, so an hour of talk fits, and cue numbers do not
 * look like figures someone gave us.
 */
const TIME = /^\s*(?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}\s*-->\s*(?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}/m

/** Also when someone typed a line of their own above the transcript. */
export const isTranscript = (text: string) => /^\uFEFF?WEBVTT\b/m.test(text) || TIME.test(text)

export function cleanTranscript(raw: string): string {
  const said: { who: string; words: string[]; typed?: boolean }[] = []
  let last = ""
  for (const block of raw.replace(/\r\n?/g, "\n").split(/\n\s*\n/)) {
    const lines = block.split("\n")
    const time = lines.findIndex((l) => TIME.test(l))
    if (time < 0) {
      // The header, notes and styles go. Anything else without a time was typed by a person, so it stays.
      const typed = lines.filter((l) => !/^\uFEFF?(?:WEBVTT|NOTE|STYLE|REGION|Kind:|Language:)/.test(l) && !/^\s*\d+\s*$/.test(l))
      if (!/^(?:NOTE|STYLE|REGION)\b/.test(block.trim()) && typed.join("").trim()) said.push({ who: "", words: [typed.join("\n").trim()], typed: true })
      continue
    }
    for (const line of lines.slice(time + 1)) {
      const voice = /<v(?:\.[^ >]*)? ([^>]+)>/.exec(line)?.[1]
      const plain = line.replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").trim()
      if (!plain || plain === last) continue // Rolling captions repeat the line before.
      last = plain
      const named = voice ? null : /^([\p{Lu}][\p{L}\p{M}.'-]*(?: [\p{L}\p{M}.'()-]+){0,4}|Speaker \d+): (.+)$/u.exec(plain)
      const who = voice?.trim() ?? named?.[1] ?? ""
      const words = named ? named[2] : plain
      const now = said.at(-1)
      if (now && !now.typed && (who === "" || who === now.who)) now.words.push(words)
      else said.push({ who, words: [words] })
    }
  }
  return said.map((s) => (s.who ? `${s.who}: ` : "") + s.words.join(" ")).join("\n")
}
