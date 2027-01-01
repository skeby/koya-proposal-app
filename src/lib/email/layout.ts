/**
 * How every email looks. Mail programs read far less HTML than browsers do: Outlook on Windows knows no flex or grid,
 * and Gmail drops much of a stylesheet. So tables make the layout, every style sits on its own element, and nothing
 * depends on a picture, because many people see an email without them.
 */
export type Tone = "good" | "wait" | "bad"

/** An email to a colleague. The designed version and the plain text are made from this, so they cannot say different things. */
export type Letter = {
  title: string
  /** A word or two at the top right. The colour repeats what the words say. */
  status?: { text: string; tone: Tone }
  paragraphs: string[]
  /** What someone wrote, kept apart from the app's own words. */
  quote?: string | null
  facts?: [label: string, value: string][]
  /** Several proposals in one email, each with its own link. `more` says what was left out. */
  items?: { title: string; side: string; detail: string; link: string }[]
  more?: string
  /** The line that an inbox shows after the subject, if it is not the first paragraph. */
  preview?: string
  /** The technical reason of a failure. */
  reason?: string
  button: { label: string; link: string }
  /** Small print under the button, and at the end of the email. */
  note?: string
  footer: string
}

export const escape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")

const INK = "#171717", SOFT = "#525252", PANEL = "#f3f3f2", LINE = "#e2e2e0"
const FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
const TONES: Record<Tone, string> = { good: "background:#dcf3e4;color:#14532d", wait: "background:#fbeccb;color:#6b4100", bad: "background:#fbe0dd;color:#8f1d13" }

const table = (style: string, rows: string, more = "") => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;${style}"${more}>${rows}</table>`
const paragraph = (text: string, style = "") => `<p dir="auto" style="margin:0 0 16px;${style}">${escape(text)}</p>`

/** The colour is on the cell as well as the link, because Outlook ignores the space around a link's text. */
const button = (label: string, link: string) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${INK}" style="background:${INK};border-radius:8px;mso-padding-alt:13px 22px"><a href="${escape(link)}" style="display:inline-block;padding:13px 22px;border-radius:8px;color:#ffffff;font-size:15px;font-weight:600;line-height:20px;text-decoration:none">${escape(label)}</a></td></tr></table>`

/** For programs that show no buttons. The address is long, so it stands at the end and small. */
const plainLink = (link: string) => `If the button does not work, open this address: <a href="${escape(link)}" style="color:${SOFT};word-break:break-all">${escape(link)}</a>`

/** The page around every email. `preview` is the line that an inbox shows after the subject. */
function page(preview: string, content: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<style>td,p,h1,div{${FONT}}td{color:${INK}}@media (max-width:480px){.side{padding-left:24px!important;padding-right:24px!important}.title{font-size:27px!important}.fact{display:block!important;width:auto!important;padding:0 0 12px!important}}</style></head>
<body style="margin:0;padding:0;background:#ffffff;color:${INK};${FONT};font-size:15px;line-height:1.6">
<div style="display:none;max-height:0;overflow:hidden">${escape(preview)}</div>
<!--[if mso]><table role="presentation" align="center" width="600"><tr><td><![endif]-->
<div style="max-width:600px;margin:0 auto;padding:24px 12px;color:${INK};${FONT};font-size:15px;line-height:1.6;overflow-wrap:anywhere;word-break:break-word">
${content}
</div>
<!--[if mso]></td></tr></table><![endif]-->
</body></html>`
}

/** The email to a client: the cover of the proposal, then the letter. */
export function clientPage(input: { title: string; tight: boolean; facts: [label: string, value: string][]; before: string[]; button: { label: string; link: string }; after: string[]; signature: string[] }): string {
  // Beside each other, and under each other on a phone.
  const cell = ([label, value]: [string, string]) =>
    `<td class="fact" valign="top" style="padding:0 20px 0 0;font-size:14px;line-height:1.45"><span style="display:block;font-size:12px;color:${SOFT}">${escape(label)}</span><strong dir="auto" style="font-weight:600">${escape(value)}</strong></td>`
  const cover = `<div style="font-size:17px;font-weight:700;line-height:24px">Koya Talent</div>
<h1 class="title" dir="auto" style="margin:44px 0 28px;font-size:32px;line-height:1.15;font-weight:600${input.tight ? ";letter-spacing:-0.025em" : ""}">${escape(input.title)}</h1>
${input.facts.length ? table("", `<tr>${input.facts.map(cell).join("")}</tr>`) : ""}`
  const letter = `${input.before.map((p) => paragraph(p)).join("\n")}
<div style="padding:8px 0 28px">${button(input.button.label, input.button.link)}</div>
${input.after.map((p) => paragraph(p)).join("\n")}
<p style="margin:24px 0 0">Best regards,<br><strong style="font-weight:600">${escape(input.signature[0])}</strong><br>${input.signature.slice(1).map(escape).join("<br>")}</p>`
  const sheet = table(`border:1px solid ${LINE};border-radius:14px;overflow:hidden`,
    `<tr><td class="side" bgcolor="${PANEL}" style="background:${PANEL};border-radius:13px 13px 0 0;padding:28px 36px 32px">${cover}</td></tr><tr><td class="side" style="padding:32px 36px 36px">${letter}</td></tr>`)
  return page(input.before.at(-1) ?? "", `${sheet}\n<p style="margin:20px 12px 0;font-size:12px;line-height:1.5;color:${SOFT}">${plainLink(input.button.link)}</p>`)
}

/** An email to a colleague: what happened, what they need to know, and one button. */
export function letterPage(l: Letter): string {
  const home = new URL(l.button.link).origin
  const status = l.status ? `<td align="right" style="white-space:nowrap"><span style="display:inline-block;padding:3px 10px;border-radius:99px;font-size:12px;font-weight:600;line-height:18px;${TONES[l.status.tone]}">${escape(l.status.text)}</span></td>` : ""
  const top = table("margin:0 0 14px", `<tr><td width="38"><img src="${escape(home)}/icon-192.png" width="28" height="28" alt="" style="display:block;border:0;border-radius:7px"></td><td style="font-size:15px;font-weight:600">Koya Proposals</td>${status}</tr>`)
  const fact = ([label, value]: [string, string]) =>
    `<tr><td valign="top" width="96" style="padding:10px 12px 10px 0;border-top:1px solid ${LINE};font-size:14px;color:${SOFT}">${escape(label)}</td><td dir="auto" valign="top" style="padding:10px 0;border-top:1px solid ${LINE};font-size:14px;font-weight:600">${escape(value)}</td></tr>`
  const item = (i: NonNullable<Letter["items"]>[number]) =>
    `<tr><td valign="top" style="padding:12px 12px 12px 0;border-top:1px solid ${LINE};font-size:14px;line-height:1.5"><a dir="auto" href="${escape(i.link)}" style="color:${INK};font-size:15px;font-weight:600;text-decoration:underline">${escape(i.title)}</a><br><span dir="auto" style="color:${SOFT}">${escape(i.detail)}</span></td><td align="right" valign="top" style="padding:12px 0;border-top:1px solid ${LINE};font-size:14px;line-height:1.6;white-space:nowrap">${escape(i.side)}</td></tr>`
  const body = [
    `<h1 dir="auto" style="margin:0 0 12px;font-size:22px;line-height:1.3;font-weight:600">${escape(l.title)}</h1>`,
    ...l.paragraphs.map((p) => paragraph(p)),
    l.quote && table("margin:4px 0 20px", `<tr><td dir="auto" bgcolor="#ffffff" style="background:#ffffff;border-radius:8px;padding:14px 16px;white-space:pre-line">${escape(l.quote)}</td></tr>`),
    l.facts?.length && table(`margin:8px 0 20px;border-bottom:1px solid ${LINE}`, l.facts.map(fact).join("")),
    l.items?.length && table(`margin:8px 0 ${l.more ? 12 : 20}px;border-bottom:1px solid ${LINE}`, l.items.map(item).join("")),
    l.more && paragraph(l.more),
    l.reason && `<p style="margin:0 0 6px;font-size:14px;color:${SOFT}">Technical reason</p>${table("margin:0 0 24px", `<tr><td bgcolor="#ffffff" style="background:#ffffff;border-radius:8px;padding:12px 14px;font-family:Consolas,Menlo,monospace;font-size:13px;line-height:1.5">${escape(l.reason)}</td></tr>`)}`,
    `<div style="padding:8px 0 0">${button(l.button.label, l.button.link)}</div>`,
    l.note && `<p style="margin:20px 0 0;font-size:13px;line-height:1.5;color:${SOFT}">${escape(l.note)}</p>`,
  ].filter(Boolean).join("\n")
  const sheet = table("", `<tr><td class="side" bgcolor="${PANEL}" style="background:${PANEL};border-radius:14px;padding:32px 36px 36px">${body}</td></tr>`)
  return page(l.preview ?? l.paragraphs.find((p) => !/^Hi .{0,100},$/.test(p)) ?? l.title, `${top}\n${sheet}\n<div style="padding:18px 12px 0;font-size:12px;line-height:1.5;color:${SOFT}"><p style="margin:0 0 8px">${escape(l.footer)}</p><p style="margin:0">${plainLink(l.button.link)}</p></div>`)
}

/** The same email as plain text, for programs that show only that. */
export const letterText = (l: Letter) => [
  l.title, ...l.paragraphs, l.quote && `“${l.quote}”`, l.facts?.map(([label, value]) => `${label}: ${value}`).join("\n"),
  ...(l.items ?? []).map((i) => `${i.title} (${i.side})\n${i.detail}\n${i.link}`), l.more,
  l.reason && `Technical reason: ${l.reason}`, `${l.button.label}: ${l.button.link}`, l.note, l.footer,
].filter(Boolean).join("\n\n")
