import "server-only"
import { AppError } from "@/lib/errors"
import { MAX_FILE_BYTES, MAX_NOTES_CHARS } from "@/lib/limits"
import { cleanTranscript, isTranscript } from "@/lib/notes/transcript"
import { cleanText } from "@/lib/proposal/fields"

/** Text, pictures and all. A normal Word file under 4 MB is far below this. */
const MAX_UNPACKED = 40 * 1024 * 1024

const startsWith = (bytes: Uint8Array, ...sig: number[]) => sig.every((b, i) => bytes[i] === b)

function decodeText(name: string, bytes: Uint8Array): string {
  if (startsWith(bytes, 0xff, 0xfe)) return new TextDecoder("utf-16le").decode(bytes)
  if (startsWith(bytes, 0xfe, 0xff)) return new TextDecoder("utf-16be").decode(bytes)
  if (bytes.subarray(0, 4000).includes(0)) {
    throw new AppError(`"${name}" is not a PDF, Word (.docx) or text file. Save it as one of those, or paste the text.`)
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder("windows-1252").decode(bytes)
  }
}

type Piece = { str: string; transform: number[]; width: number; height: number; hasEOL: boolean }

/**
 * Joins the pieces of text on a page. Letters missing from a PDF's main font, such as ₦ and ọ,
 * are often drawn after the rest of their line, so a line drawn out of order is put back by position.
 */
function pageText(pieces: Piece[]): string {
  const lines: Piece[][] = [[]]
  for (const piece of pieces) {
    lines.at(-1)!.push(piece)
    if (piece.hasEOL) lines.push([])
  }
  return lines.map((line) => {
    const x = (piece: Piece) => piece.transform[4]
    const drawn = line.filter((piece) => piece.str && piece.height > 0)
    const level = drawn.every((piece) => piece.transform[1] === 0)
    if (!level || drawn.every((piece, i) => i === 0 || x(piece) >= x(drawn[i - 1]))) return line.map((piece) => piece.str).join("")
    drawn.sort((a, b) => x(a) - x(b))
    return drawn.map((piece, i) => {
      const gap = i === 0 ? 0 : x(piece) - x(drawn[i - 1]) - drawn[i - 1].width
      return (gap > piece.height * 0.15 ? " " : "") + piece.str
    }).join("")
  }).join("\n")
}

/**
 * How large a zipped file says it is once unpacked, from the list of contents at its end. A small file can
 * unpack to gigabytes and take the server down, so this is read before anything is unpacked.
 */
export function unpackedSize(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = bytes.length - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) return 0 // Not a whole zip file, so there is nothing to unpack.
  let total = 0
  for (let at = view.getUint32(end + 16, true); at + 46 <= end && view.getUint32(at, true) === 0x02014b50;) {
    total += view.getUint32(at + 24, true)
    at += 46 + view.getUint16(at + 28, true) + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
  return total
}

/** Reads the text out of a file. The type comes from the content, not the file name. */
export async function readFileText(name: string, bytes: Uint8Array): Promise<string> {
  if (bytes.length === 0) throw new AppError(`"${name}" is empty.`)
  if (bytes.length > MAX_FILE_BYTES) throw new AppError(`"${name}" is larger than 4 MB. Paste the part that matters instead.`)

  let text: string
  if (startsWith(bytes, 0x25, 0x50, 0x44, 0x46)) {
    try {
      const { getDocumentProxy } = await import("unpdf")
      const pdf = await getDocumentProxy(bytes.slice())
      if (pdf.numPages > 100) throw new AppError(`"${name}" has ${pdf.numPages} pages. The limit is 100.`)
      const pages: string[] = []
      for (let n = 1; n <= pdf.numPages; n++) {
        const { items } = await (await pdf.getPage(n)).getTextContent()
        pages.push(pageText(items.filter((item) => "str" in item)))
      }
      text = pages.join("\n\n")
    } catch (error) {
      if (error instanceof AppError) throw error
      const kind = (error as Error)?.name
      throw new AppError(
        kind === "PasswordException"
          ? `"${name}" is password-protected. Remove the password, or paste the text.`
          : `"${name}" could not be opened. It may be damaged. Paste the text instead.`
      )
    }
  } else if (startsWith(bytes, 0x50, 0x4b)) {
    if (unpackedSize(bytes) > MAX_UNPACKED) throw new AppError(`"${name}" is too large once it is unpacked. Paste the part that matters instead.`)
    try {
      const mammoth = (await import("mammoth")).default
      text = (await mammoth.extractRawText({ buffer: Buffer.from(bytes) })).value
    } catch {
      throw new AppError(`"${name}" is not a Word document we can read. Save it as .docx, or paste the text.`)
    }
  } else if (startsWith(bytes, 0xd0, 0xcf, 0x11, 0xe0)) {
    throw new AppError(`"${name}" is an old Word file (.doc) or a protected one. Save it as .docx without a password, or paste the text.`)
  } else {
    text = decodeText(name, bytes)
  }
  return checkedText(text, `"${name}"`)
}

/** A scan often has a printed header and nothing else, so count readable words, not characters. Pasted text can be short. */
export function checkedText(raw: string, what: string, least = 8): string {
  const text = cleanText(isTranscript(raw) ? cleanTranscript(raw) : raw)
  const words = text.replace(/https?:\/\/\S+/g, " ").match(/\p{L}{2,}/gu)?.length ?? 0
  if (words < least) {
    throw new AppError(least < 8 ? "There is not enough text here to use. Add a little more." : `No readable text was found in ${what}. If it is a scan, paste the text instead. It was not added.`)
  }
  if (text.length > MAX_NOTES_CHARS) {
    throw new AppError(`${what} has ${text.length.toLocaleString("en")} characters. The limit is 60,000. Paste the part that matters instead.`)
  }
  return text
}
