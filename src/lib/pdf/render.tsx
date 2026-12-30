import "server-only"
import path from "node:path"
import { Document, Font, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer"
import { canTighten, type Block, type Card, type DocSection, type ProposalDoc, type Run } from "@/lib/proposal/document"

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

/** The page margins, and the column that the section titles stand in. */
const X = 50, Y = 50, TITLES = 124
const s = StyleSheet.create({
  page: { fontFamily: FONTS, fontSize: 10.5, lineHeight: 1.55, color: "#171717", paddingVertical: Y, paddingHorizontal: X },
  // Negative margins let the panel reach the edges of the first page.
  cover: { backgroundColor: "#f3f3f2", marginTop: -Y, marginHorizontal: -X, paddingTop: 38, paddingBottom: 30, paddingHorizontal: X, marginBottom: 4 },
  brand: { fontSize: 13, fontWeight: 600, letterSpacing: -0.3 },
  title: { fontSize: 31, fontWeight: 600, lineHeight: 1.14, marginTop: 58, marginBottom: 24 },
  facts: { flexDirection: "row", gap: 20 },
  // Equal shares, so a long name wraps under itself and never runs into the next one.
  fact: { flexGrow: 1, flexBasis: 0 },
  strong: { fontWeight: 600 },
  label: { fontSize: 8.5, color: "#666666" },
  // The title stands beside the text, outside its flow, so a long section breaks over pages like plain text.
  section: { paddingLeft: TITLES, paddingTop: 20, paddingBottom: 13 },
  rule: { borderBottom: "0.75pt solid #dedede" },
  heading: { position: "absolute", left: -TITLES, top: 0, width: TITLES - 16, fontSize: 12, fontWeight: 600, lineHeight: 1.35 },
  sub: { fontWeight: 600, marginTop: 4, marginBottom: 3 },
  paragraph: { marginBottom: 7 },
  item: { flexDirection: "row", marginBottom: 4 },
  bullet: { width: 12 },
  cards: { flexDirection: "row", gap: 7, marginBottom: 7 },
  card: { flexGrow: 1, flexBasis: 0, backgroundColor: "#f3f3f2", borderRadius: 5, paddingVertical: 9, paddingHorizontal: 11, fontSize: 9.75, lineHeight: 1.5 },
  box: { backgroundColor: "#171717", color: "#ffffff", borderRadius: 5, paddingVertical: 12, paddingHorizontal: 14, marginBottom: 9 },
  value: { fontWeight: 600, fontSize: 13, lineHeight: 1.4 },
  footer: { position: "absolute", top: 805, fontSize: 8, color: "#666666", lineHeight: 1.2 },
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

/** Two cards beside each other stay on one page. Long ones get the full width, and may go on to the next page. */
const cardRows = (cards: Card[]) => {
  const across = cards.some((c) => textOf(c.runs).length > 420) ? 1 : 2
  return Array.from({ length: Math.ceil(cards.length / across) }, (_, i) => cards.slice(i * across, (i + 1) * across))
}
const CardRow = ({ cards }: { cards: Card[] }) => (
  <View style={s.cards} wrap={cards.some((c) => isLong(c.runs))}>
    {cards.map((c, i) => <View key={i} style={s.card}><Text style={{ ...s.strong, ...side(c.name) }}>{plain(c.name)}</Text><Runs runs={c.runs} style={{ color: "#404040" }} /></View>)}
  </View>
)

/** The title stays on the same page as the start of its text, such as the price box or the first two cards. */
function Section({ section, end }: { section: DocSection; end?: React.ReactNode }) {
  const [first, ...rest] = section.blocks
  // The last paragraph goes with the signature, so a page never holds the signature alone.
  const closing = end && rest.at(-1)?.type === "paragraph" ? rest.pop() : null
  const list = first?.type === "list" ? first : null, cards = first?.type === "cards" ? cardRows(first.items) : null
  const breaks = first?.type === "paragraph" || Boolean(list && isLong(list.items[0])) || Boolean(cards?.[0].some((c) => isLong(c.runs))) || (first?.type === "fact" && isTall(first.value))
  return (
    <>
      {/* An empty line that asks for room for the padding and two lines of text. Without it, the title could stay behind alone. */}
      <View minPresenceAhead={62} />
      <View style={{ ...s.section, ...(end ? {} : s.rule) }}>
        <View wrap={breaks} minPresenceAhead={first?.type === "heading" ? 40 : 0}>
          <Text style={s.heading}>{section.title}</Text>
          {list ? <Item runs={list.items[0]} /> : cards ? <CardRow cards={cards[0]} /> : first && <View style={first.type === "heading" ? { marginTop: -4 } : {}}><PdfBlock block={first} /></View>}
        </View>
        {list && <PdfBlock block={{ type: "list", items: list.items.slice(1) }} />}
        {cards?.slice(1).map((row, i) => <CardRow key={i} cards={row} />)}
        {rest.map((b, i) => <PdfBlock key={i} block={b} />)}
        {end && <View wrap={closing?.type === "paragraph" && isLong(closing.runs)}>{closing && <PdfBlock block={closing} />}{end}</View>}
      </View>
    </>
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
    case "cards": return <>{cardRows(block.items).map((row, i) => <CardRow key={i} cards={row} />)}</>
    case "fact": return (
      <View style={s.box} wrap={isTall(block.value)}><Text style={{ ...s.label, color: "#c4c4c4" }}>{block.label}</Text><Text style={{ ...s.value, ...side(block.value) }}>{plain(block.value)}</Text></View>
    )
    // An approved proposal has no gaps. If one ever got here, stop rather than print it.
    case "gap": throw new Error(`The approved proposal is missing: ${block.label}`)
  }
}

/** One very long word in a company name would run over the edge, so it gets smaller letters. Words are broken after 40. */
const titleSize = (title: string) => {
  const longest = Math.min(40, Math.max(...title.split(/\s+/).map((w) => w.length)))
  return longest > 22 ? { fontSize: Math.floor(495 / (longest * 0.66)) } : { maxWidth: 420 }
}

export async function renderPdf(doc: ProposalDoc): Promise<Buffer> {
  await loadFonts()
  const signature = <View style={{ paddingTop: 16 }}><Text style={{ marginBottom: 5 }}>Warm regards,</Text>{doc.signature.map((l, i) => <Text key={l} style={i === 0 ? s.strong : {}}>{plain(l)}</Text>)}</View>
  return renderToBuffer(
    <Document title={doc.title} author="Koya Talent" language="en">
      <Page size="A4" style={s.page}>
        <Text style={{ ...s.footer, left: X, width: 380 }} fixed>{plain(doc.title).slice(0, 90)}</Text>
        <Text style={{ ...s.footer, right: X, width: 90, textAlign: "right" }} fixed render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        <View style={s.cover} wrap={false}>
          <Text style={s.brand}>Koya Talent</Text>
          <Text style={{ ...s.title, ...titleSize(doc.title), ...(canTighten(doc.title) ? { letterSpacing: -0.9 } : {}) }}>{plain(doc.title)}</Text>
          <View style={s.facts}>
            {doc.facts.map((f) => (
              <View key={f.label} style={s.fact}><Text style={s.label}>{f.label}</Text><Text style={s.strong}>{plain(f.value ?? "")}</Text></View>
            ))}
          </View>
        </View>
        {doc.sections.map((section, i) => <Section key={section.key} section={section} end={i === doc.sections.length - 1 && signature} />)}
      </Page>
    </Document>
  )
}
