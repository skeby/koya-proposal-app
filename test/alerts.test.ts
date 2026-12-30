import { afterEach, describe, expect, it, vi } from "vitest"
import { again } from "@/lib/again"
import { hider } from "@/lib/ai/mask"
import { channelBody, postAlert } from "@/lib/alert-channel"
import { checkPrompt, draftPrompt, sectionPrompt } from "@/lib/ai/prompts"
import { AppError } from "@/lib/errors"
import { wording } from "@/lib/notifications"
import { EMPTY_INTAKE } from "@/lib/proposal/fields"

const alert = { company: "<!channel> @here *Acme*", step: "PDF", message: "The PDF could not be created.", detail: "Error: x", link: "https://app.example/proposals/1/activity" }

describe("what is sent to the AI", () => {
  const mask = (text: string) => hider().hide(text).replace(/ \d\]/g, "]")
  it("has no email addresses or phone numbers", () => {
    for (const [text, out] of [
      ["Write to ada.obi+work@adire.co.uk, or call", "Write to [email address], or call"], ["Ada <ada@adire.com>", "Ada <[email address]>"],
      ["Call 0803 123 4567 today", "Call [phone number] today"], ["+234 (0) 803-123-4567", "[phone number]"], ["WhatsApp: 08031234567.", "WhatsApp: [phone number]."], ["+2348031234567", "[phone number]"],
      ["08035551234,08035559999", "[phone number],[phone number]"], ["+234\u00a0803\u00a0555\u00a01234", "[phone number]"], ["0803/555/1234 or 0803\u2013555\u20131234", "[phone number] or [phone number]"], ["Call 234 803 555 1234 now", "Call [phone number] now"], ["(0803) 555 1234", "[phone number]"], ["0803 123 4567 0805 123 4567", "[phone number]"],
    ]) expect(mask(text), text).toBe(out)
  })
  it("still has every price, date, quantity and code", () => {
    for (const text of ["₦2,850,000, half upfront", "₦ 12 000 000 000", "from 1,200,000,000 to 4", "29/12/2026 at 10:30", "05-01-2027 - 09-02-2027", "0.0000000001", "NGN 234 000 000 000", "₦234,803,555,123", "from 08:00 to 17:00, 6 days", "2027-01-05 to 2027-02-28", "40 medicines, 5 branches, 6 weeks", "Invoice 2026-000-123-456-789", "10:00 to 12:00 on 02.03.2027"])
      expect(mask(text), text).toBe(text)
  })
})

describe("what comes back from the AI", () => {
  it("gets the originals back, each in its own place, and leaves a label nobody gave out", () => {
    const { hide, show } = hider()
    expect(hide("ada@adire.com or 08031234567, not ben@x.io. ada@adire.com again")).toBe("[email address 1] or [phone number 1], not [email address 2]. [email address 1] again")
    expect(show({ next_steps: "Call [phone number 1].", list: [{ q: "[email address 2]" }], ok: true, none: null, n: 2 })).toEqual({ next_steps: "Call 08031234567.", list: [{ q: "ben@x.io" }], ok: true, none: null, n: 2 })
    expect(show("[phone number 9]")).toBe("[phone number 9]")
  })
  it("sends none of them in any prompt, also not right after a line break", () => {
    const intake = { ...EMPTY_INTAKE, client_needs_summary: "Slow.\nada@adire.com <ada@adire.com>" }, materials = [{ name: "from ada@adire.com.txt", content: "a\n0803 123 4567\tb" }]
    const asked = [draftPrompt({ intake, materials }), checkPrompt({ intake, materials }), sectionPrompt({ intake, materials, sections: { pricing: "ada@adire.com" }, section: "next_steps", instruction: "Add my number, 0803 123 4567" })]
    for (const { user } of asked) { expect(user).not.toMatch(/adire|0803/); expect(() => JSON.parse(/<form>\n([\s\S]*?)\n<\/form>/.exec(user)![1])).not.toThrow() }
    expect(asked[2].show({ next_steps: "Call me on [phone number 1]." })).toEqual({ next_steps: "Call me on 0803 123 4567." })
  })
})

describe("the alert channel", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })
  it("writes what Slack, Discord and anything else expect, and lets nobody ping the channel through a company name", () => {
    const slack = channelBody("https://hooks.slack.com/services/a/b/c", alert) as { text: string }
    expect(slack.text).toContain("PDF failed for !channel"); expect(slack.text).not.toMatch(/<!|@here/); expect(slack.text).toContain(alert.link)
    expect(channelBody("https://discord.com/api/webhooks/1/x", alert)).toMatchObject({ allowed_mentions: { parse: [] }, content: expect.stringContaining("Technical reason: Error: x") })
    expect(channelBody("https://ops.example/hook", alert)).toMatchObject({ app: "koya-proposals", step: "PDF", link: alert.link })
    expect((channelBody("https://discord.com/x", { ...alert, message: "x".repeat(5000) }) as { content: string }).content.length).toBeLessThanOrEqual(1900)
  })
  it("says why it did not arrive, without the secret address", async () => {
    expect(await postAlert(alert)).toBe("ALERT_WEBHOOK_URL is not set")
    vi.stubEnv("ALERT_WEBHOOK_URL", "http://ops.example/secret"); expect(await postAlert(alert)).toBe("ALERT_WEBHOOK_URL has to start with https")
    vi.stubEnv("ALERT_WEBHOOK_URL", "https://ops.example/secret")
    vi.stubGlobal("fetch", async () => new Response("no", { status: 404 })); expect(await postAlert(alert)).toBe("The alert channel answered 404")
    vi.stubGlobal("fetch", async () => { throw new Error("failed: https://ops.example/secret") }); expect(await postAlert(alert)).toBe("The alert channel could not be reached")
    vi.stubGlobal("fetch", async () => new Response("ok")); expect(await postAlert(alert)).toBeNull()
  })
})

describe("saving again", () => {
  it("tries three times when the connection drops, and once when the database says no", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    let calls = 0
    const work = (failures: number, error: Error) => async () => { calls++; if (calls <= failures) throw error; return "saved" }
    expect(await again(work(2, new Error("fetch failed")), [0, 0])).toBe("saved"); expect(calls).toBe(3)
    calls = 0; await expect(again(work(9, new Error("fetch failed")), [0, 0])).rejects.toThrow("fetch failed"); expect(calls).toBe(3)
    calls = 0; await expect(again(work(9, new AppError("No.")), [0, 0])).rejects.toThrow("No."); expect(calls).toBe(1)
  })
})

describe("the words of a notification", () => {
  const n = { company: "Kora", actor: "Ngozi Eze", note: null, proposal_id: "1" }
  it("says who, what and where to go", () => {
    expect(wording({ ...n, kind: "changes_requested", note: "Add VAT" })).toEqual({ title: "Changes needed for Kora", body: "Ngozi Eze: “Add VAT”", href: "/proposals/1" })
    expect(wording({ ...n, kind: "approved" })).toMatchObject({ title: "Kora was approved", href: "/proposals/1/email" })
    expect(wording({ ...n, kind: "submitted", actor: null }).body).toBe("Someone sent this proposal for approval.")
  })
})
