import "server-only"
import path from "node:path"
import { Document, Font, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer"
import type { Block, DocSection, ProposalDoc, Run } from "@/lib/proposal/document"

// Inter, because Geist and the built-in PDF fonts have no naira sign.
const font = (file: string) => path.join(process.cwd(), "assets", "fonts", file)
Font.register({
  family: "Inter",
  fonts: [{ src: font("Inter_400Regular.ttf") }, { src: font("Inter_600SemiBold.ttf"), fontWeight: 600 }],
})
Font.registerHyphenationCallback((word) => {
  // Break only words too long for the line, such as a pasted web address.
  if (word.length <= 45) return [word]
  return word.match(/.{1,40}/gu) ?? [word]
})

const s = StyleSheet.create({
  page: { fontFamily: "Inter", fontSize: 10.5, lineHeight: 1.55, color: "#171717", paddingVertical: 56, paddingHorizontal: 60 },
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

/** The font has no emoji, and a missing character would print as a wrong one. It does have ©, ® and ™. */
const plain = (text: string) => text.normalize("NFC").replace(/(?![©®™])[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}]/gu, "")

const Runs = ({ runs }: { runs: Run[] }) => (
  <>{runs.map((r, i) => <Text key={i} style={r.bold ? { fontWeight: 600 } : {}}>{plain(r.text)}</Text>)}</>
)

/** An item stays on one page, unless it is so long that it might not fit on one. */
const isLong = (runs: Run[]) => runs.reduce((n, r) => n + r.text.length, 0) > 1500
const Item = ({ runs }: { runs: Run[] }) => (
  <View style={s.item} wrap={isLong(runs)}><Text style={s.bullet}>•</Text><Text style={{ flex: 1 }}><Runs runs={runs} /></Text></View>
)

/** A heading stays on the same page as the start of what follows it, such as the price box. */
function Section({ section }: { section: DocSection }) {
  const [first, ...rest] = section.blocks
  const list = first?.type === "list" ? first : null
  return (
    <View style={s.section}>
      <View wrap={first?.type === "paragraph" || Boolean(list && isLong(list.items[0]))}>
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
    case "heading": return <Text style={s.sub} minPresenceAhead={30}>{plain(block.text)}</Text>
    case "paragraph": return <Text style={s.paragraph}><Runs runs={block.runs} /></Text>
    case "list": return (
      <View style={{ marginBottom: 5 }}>
        {block.items.map((runs, i) => <Item key={i} runs={runs} />)}
      </View>
    )
    case "fact": return (
      <View style={s.box} wrap={false}><Text style={s.label}>{block.label}</Text><Text style={s.value}>{plain(block.value)}</Text></View>
    )
    // An approved proposal has no gaps. If one ever got here, stop rather than print it.
    case "gap": throw new Error(`The approved proposal is missing: ${block.label}`)
  }
}

export async function renderPdf(doc: ProposalDoc): Promise<Buffer> {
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
