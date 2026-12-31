import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { lineOf, log, logError, nameless, reasonOf, safe, short } from "@/lib/log"

const at = new Date("2026-12-31T12:45:02.123Z")

describe("a line in the log", () => {
  it("has the time, the level, the step and the facts, and leaves out empty ones", () => {
    expect(lineOf(at, "info", "pdf.created", { id: "1f0c2b7a", ms: 812, reason: null, step: undefined, by: "" })).toBe("2026-12-31T12:45:02.123Z INFO  pdf.created id=1f0c2b7a ms=812")
    expect(lineOf(at, "error", "email.failed", { reason: "The to address is not valid.", ms: 0 })).toBe('2026-12-31T12:45:02.123Z ERROR email.failed reason="The to address is not valid." ms=0')
  })
  it("stays one line, whatever is in it", () => {
    expect(lineOf(at, "error", "x", { reason: 'a\nb "c"\r\nERROR fake' }).split("\n")).toHaveLength(1)
    expect(lineOf(at, "error", "x", { reason: "y".repeat(5000) }).length).toBeLessThan(600)
  })
  it("never holds a key, a private link, an address or what was written", () => {
    // Put together here, so that this file holds nothing that looks like a key.
    const secrets = [["sk", "ant", "api03", "abcdef123456"].join("-"), ["re", "AbCdEf123456"].join("_"), ["whsec", "bG9jYWxsb2Nh"].join("_"), ["sb", "secret", "abcdef123"].join("_"), ["eyJhbGciOi", "eyJzdWIi", "c2lnbmF0"].join(".")]
    for (const s of secrets) expect(safe(`key ${s} refused`)).toBe("key [key] refused")
    expect(safe("Authorization: Bearer local-daily-secret")).not.toContain("daily")
    expect(safe(`GET /p/${"3f".repeat(32)} and /join/${"aB_-".repeat(10)}`)).toBe("GET /p/[link] and /join/[link]")
    expect(safe("ada.obi+x@kora.example is already saved")).toBe("[address] is already saved")
    expect(safe('not JSON: {"introduction": "Thank you, Amara')).toBe("not JSON")
  })
  it("keeps what helps to find the cause", () => {
    for (const s of ["storage: The object exceeded the maximum allowed size", "Database function get_x failed: relation does not exist", "/proposals/1f0c2b7a-0000-4000-8000-000000000000", "validation_error (422): refused", "re-generated twice"]) expect(safe(s)).toBe(s)
  })
  it("takes the reason from anything that was thrown", () => {
    expect(reasonOf(new TypeError("x"))).toBe("TypeError: x"); expect(reasonOf(new Error("x"))).toBe("x"); expect(reasonOf("x")).toBe("x"); expect(reasonOf({ a: 1 })).toBe('{"a":1}'); expect(reasonOf(undefined)).toBe("unknown")
    expect(short("1f0c2b7a-0000-4000-8000-000000000000")).toBe("1f0c2b7a"); expect(short(null)).toBe(null)
  })
})

describe("a refusal in the log", () => {
  it("leaves out who or which client it is about, for every text in the database", () => {
    const all = readdirSync("supabase/migrations").sort().map((f) => readFileSync(`supabase/migrations/${f}`, "utf8")).join("\n")
    // Texts with a name of a stage, a number or a field in them. Anything else that is put together is taken to hold a name.
    const harmless = /^(Supporting material would|You already approved|You are |Give stage|Two stages|Enter an amount|Check the amounts|Choose at least|This proposal goes through|Only |%s cannot be|%s and )/
    const texts = [...all.matchAll(/private\.fail\(\s*format\(\s*'((?:[^']|'')*%(?:[^']|'')*)'/g)].map((m) => m[1].replaceAll("''", "'")).filter((t) => !harmless.test(t))
    expect(texts.length).toBeGreaterThan(5)
    for (const t of texts) expect(nameless(t.replaceAll("%s", "Zed Quill")), t).not.toContain("Zed")
  })
  it("keeps the other texts as they are", () => {
    for (const t of ["You already approved this proposal. It now waits for someone else at stage 2, Management.", "Someone else changed the approval flow while this page was open, so your changes were not saved.", "This proposal changed since you opened it. Reload the page and read it again.", "Nobody else can approve this proposal at the moment. Ask whoever runs the app."]) expect(nameless(t)).toBe(t)
    expect(nameless("Tunde Bakare is already on the team with this address.")).toBe("[name] is already on the team with this address.")
  })
})

describe("the log file", () => {
  let dir: string
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "koya-log-")); for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation(() => {}) })
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); rmSync(dir, { recursive: true, force: true }) })
  const read = (path: string) => readFileSync(path, "utf8").trim().split("\n")

  it("is made on the first line, with its folder, and each line is added", () => {
    const path = join(dir, "logs/app.log"); vi.stubEnv("LOG_FILE", path)
    log("info", "one"); logError("two", new Error("broken"), { id: "1f0c2b7a" })
    expect(read(path).map((l) => l.slice(25))).toEqual(["INFO  one", "ERROR two id=1f0c2b7a reason=broken"])
    expect(console.log).toHaveBeenCalledTimes(1); expect(console.error).toHaveBeenCalledTimes(1)
  })
  it("starts again when it is large, and keeps the one before", () => {
    const path = join(dir, "big.log"); writeFileSync(path, "x".repeat(5_000_001)); vi.stubEnv("LOG_FILE", path)
    log("info", "new"); expect(read(path)).toHaveLength(1); expect(readFileSync(`${path}.old`).length).toBe(5_000_001)
  })
  it("cannot stop the app when it cannot be written", () => {
    writeFileSync(join(dir, "file"), ""); vi.stubEnv("LOG_FILE", join(dir, "file/app.log"))
    expect(() => { log("info", "one"); log("info", "two") }).not.toThrow(); expect(console.log).toHaveBeenCalledTimes(2)
    // Said once, not with every line.
    expect(console.error).toHaveBeenCalledTimes(1)
  })
  it("is not written on Vercel, where files do not last", () => {
    const path = join(dir, "app.log"); vi.stubEnv("LOG_FILE", path); vi.stubEnv("VERCEL", "1")
    log("info", "one"); expect(() => readFileSync(path)).toThrow(); expect(console.log).toHaveBeenCalledTimes(1)
  })
})
