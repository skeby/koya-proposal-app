/** Turns the words for a date in the notes into yyyy-mm-dd. Claude finds the words; this works out the day. */
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
const MONTH_NAME = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"

const text = (d: Date) => d.toISOString().slice(0, 10)
const real = (y: number, m: number, d: number) => {
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date : null
}

export function readDate(words: string, today: string): string | null {
  const now = new Date(`${today}T00:00:00Z`)
  const back = (days: number) => text(new Date(now.getTime() - days * 86_400_000))
  const w = words.toLowerCase().replace(/[,.]/g, " ").replace(/\s+/g, " ").trim()

  // "Last week Tuesday" and "earlier this week" name a week, not a day we can be sure of.
  if (/\bweeks?\b/.test(w)) return null
  if (/\b(?:today|tonight|this (?:morning|afternoon|evening)|just now)\b/.test(w) || w === "earlier") return today
  if (/\bday before yesterday\b/.test(w)) return back(2)
  if (/\b(?:yesterday|last night)\b/.test(w)) return back(1)
  const ago = /\b(\d{1,2}|two|three|four|five|six) days ago\b/.exec(w)
  if (ago) return back(Number(ago[1]) || ["two", "three", "four", "five", "six"].indexOf(ago[1]) + 2)

  const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(w)
  if (iso) { const d = real(+iso[1], +iso[2], +iso[3]); return d && text(d) }
  // Day first, as people write it here.
  const slashed = /\b(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})\b/.exec(w)
  if (slashed) { const y = +slashed[3]; const d = real(y < 100 ? 2000 + y : y, +slashed[2], +slashed[1]); return d && text(d) }

  const dayFirst = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${MONTH_NAME}\\b(?: (\\d{4}))?`).exec(w)
  const monthFirst = new RegExp(`\\b${MONTH_NAME} (\\d{1,2})(?:st|nd|rd|th)?\\b(?: (\\d{4}))?`).exec(w)
  const [day, month, year] = dayFirst ? [dayFirst[1], dayFirst[2], dayFirst[3]] : monthFirst ? [monthFirst[2], monthFirst[1], monthFirst[3]] : []
  if (day && month) {
    const m = MONTHS.indexOf(month.slice(0, 3)) + 1
    const y = year ? +year : now.getUTCFullYear()
    let d = real(y, m, +day)
    // Without a year it is the last time that date came round, since a call has already happened.
    if (d && !year && d > now) d = real(y - 1, m, +day)
    return d && text(d)
  }

  const named = DAYS.findIndex((d) => new RegExp(`\\b${d.slice(0, 3)}(?:${d.slice(3)})?\\b`).test(w))
  if (named >= 0) {
    const gap = (now.getUTCDay() - named + 7) % 7
    return back(gap === 0 && /\blast\b/.test(w) ? 7 : gap)
  }
  return null
}
