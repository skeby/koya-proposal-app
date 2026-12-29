import "server-only"
import path from "node:path"
import { Document, Font, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer"
import type { Block, DocSection, ProposalDoc, Run } from "@/lib/proposal/document"

/**
 * Each character is drawn with the first of these fonts that has it. Inter comes first, because Geist and the
 * built-in PDF fonts have no naira sign. A PDF only carries the characters it uses, so it stays small.
 */
const FONTS = ["Inter", "IBMPlexSansArabic", "NotoSansSC"]
const file = (name: string) => path.join(process.cwd(), "assets", "fonts", name)
for (const family of FONTS) {
  Font.register({ family, fonts: [{ src: file(`${family}_400Regular.ttf`) }, { src: file(`${family}_600SemiBold.ttf`), fontWeight: 600 }] })
}
Font.registerHyphenationCallback((word, split) => {
  // Chinese and Japanese have no spaces, so the library decides where their lines may end.
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(word)) return split(word)
  // Break only words too long for the line, such as a pasted web address. Without a hyphen, which would look like part of the address.
  if (word.length <= 45) return [word]
  return (word.match(/.{1,40}/gu) ?? [word]).map((string) => ({ string, hyphen: null }))
})

const s = StyleSheet.create({
  page: { fontFamily: FONTS, fontSize: 10.5, lineHeight: 1.55, color: "#171717", paddingVertical: 56, paddingHorizontal: 60 },
  title: { fontSize: 22, fontWeight: 600, lineHeight: 1.25, marginBottom: 16 },
  facts: { borderTop: "1pt solid #e5e5e5", borderBottom: "1pt solid #e5e5e5", paddingVertical: 10, marginBottom: 24, flexDirection: "row", gap: 24 },
  fact: { flexGrow: 1, flexBasis: 0 },
  label: { fontSize: 8.5, color: "#737373" },
  section: { marginBottom: 18 },
  heading: { fontSize: 14, fontWeight: 600, marginBottom: 6, lineHeight: 1.3 },
  sub: { fontWeight: 600, marginTop: 4, marginBottom: 3 },
  paragraph: { marginBottom: 7 },
  item: { flexDirection: "row", marginBottom: 4 },
  bullet: { width: 12 },
  box: { backgroundColor: "#f5f5f5", borderRadius: 4, padding: 10, marginBottom: 8 },
  value: { fontWeight: 600, fontSize: 12 },
  footer: { position: "absolute", top: 800, fontSize: 8, color: "#737373", lineHeight: 1.2 },
})

type Style = Record<string, string | number>
type Glyphs = { data: { hasGlyphForCodePoint: (code: number) => boolean } }
/** Whether any of the fonts has this character. They have to be loaded first. */
const inFonts = (code: number) => FONTS.some((fontFamily) => (Font.getFont({ fontFamily, fontWeight: 400 }) as unknown as Glyphs).data.hasGlyphForCodePoint(code))
const loadFonts = () => Promise.all(FONTS.map((fontFamily) => Font.load({ fontFamily, fontWeight: 400 })))

/** Arabic vowel signs, which everyday writing leaves out. The library draws them beside their letter, so the PDF leaves them out too. */
const VOWELS = /[\u064b-\u065f\u0670]/g

/** A line that starts with Arabic or Hebrew runs from right to left. A name inside an English line needs nothing. */
const side = (text: string) => (/^\P{L}*[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(text) ? { direction: "rtl" as const } : {})
const textOf = (runs: Run[]) => runs.map((r) => r.text).join("")

/**
 * A character no font has would print as a different one, such as "C" for "元". Emoji are only
 * decoration, so they go. Anything else becomes "□", so that a gap can be seen. The app warns about these before approval.
 */
const plain = (text: string) =>
  [...text.normalize("NFC").replace(VOWELS, "")].map((c) => (/\s/.test(c) || inFonts(c.codePointAt(0)!) ? c : /[\p{Extended_Pictographic}\p{Cf}\p{Mn}\p{Me}\p{Emoji_Modifier}\p{Regional_Indicator}]/u.test(c) ? "" : "□")).join("")

/** One paragraph or item. The library reads the direction from each piece, so each piece says it too. */
function Runs({ runs, style }: { runs: Run[]; style: Style }) {
  const from = side(textOf(runs))
  return <Text style={{ ...style, ...from }}>{runs.map((r, i) => <Text key={i} style={{ ...from, ...(r.bold ? { fontWeight: 600 } : {}) }}>{plain(r.text)}</Text>)}</Text>
}

/** An item stays on one page, unless it is so long that it might not fit on one. */
const isLong = (runs: Run[]) => runs.reduce((n, r) => n + r.text.length, 0) > 1500
/** A price of a few lines stays in one box. A very long one has to be able to go on to the next page. */
const isTall = (value: string) => value.split("\n").length > 15
function Item({ runs }: { runs: Run[] }) {
  const right = "direction" in side(textOf(runs))
  return (
    <View style={{ ...s.item, ...(right ? { flexDirection: "row-reverse" } : {}) }} wrap={isLong(runs)}>
      <Text style={{ ...s.bullet, ...(right ? { textAlign: "right" } : {}) }}>•</Text><Runs runs={runs} style={{ flex: 1 }} />
    </View>
  )
}

/** A heading stays on the same page as the start of what follows it, such as the price box. */
function Section({ section }: { section: DocSection }) {
  const [first, ...rest] = section.blocks
  const list = first?.type === "list" ? first : null
  return (
    <View style={s.section}>
      <View wrap={first?.type === "paragraph" || Boolean(list && isLong(list.items[0])) || (first?.type === "fact" && isTall(first.value))}>
        <Text style={s.heading} minPresenceAhead={50}>{section.number}. {section.title}</Text>
        {list ? <Item runs={list.items[0]} /> : first && <PdfBlock block={first} />}
      </View>
      {list && <PdfBlock block={{ type: "list", items: list.items.slice(1) }} />}
      {rest.map((b, i) => <PdfBlock key={i} block={b} />)}
    </View>
  )
}

function PdfBlock({ block }: { block: Block }) {
  switch (block.type) {
    case "heading": return <Text style={{ ...s.sub, ...side(block.text) }} minPresenceAhead={30}>{plain(block.text)}</Text>
    case "paragraph": return <Runs runs={block.runs} style={s.paragraph} />
    case "list": return (
      <View style={{ marginBottom: 5 }}>
        {block.items.map((runs, i) => <Item key={i} runs={runs} />)}
      </View>
    )
    case "fact": return (
      <View style={s.box} wrap={isTall(block.value)}><Text style={s.label}>{block.label}</Text><Text style={{ ...s.value, ...side(block.value) }}>{plain(block.value)}</Text></View>
    )
    // An approved proposal has no gaps. If one ever got here, stop rather than print it.
    case "gap": throw new Error(`The approved proposal is missing: ${block.label}`)
  }
}

export async function renderPdf(doc: ProposalDoc): Promise<Buffer> {
  await loadFonts()
  return renderToBuffer(
    <Document title={doc.title} author="Koya Talent" language="en">
      <Page size="A4" style={s.page}>
        <Text style={{ ...s.footer, left: 60, width: 380 }} fixed>{plain(doc.title).slice(0, 90)}</Text>
        <Text style={{ ...s.footer, right: 60, width: 90, textAlign: "right" }} fixed render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        <Text style={s.title}>{plain(doc.title)}</Text>
        <View style={s.facts}>
          {doc.facts.map((f) => (
            <View key={f.label} style={s.fact}><Text style={s.label}>{f.label}</Text><Text>{plain(f.value ?? "")}</Text></View>
          ))}
        </View>
        {doc.sections.map((section) => <Section key={section.key} section={section} />)}
        <View wrap={false}><Text>Warm regards,</Text>{doc.signature.map((l) => <Text key={l}>{plain(l)}</Text>)}</View>
      </Page>
    </Document>
  )
}
