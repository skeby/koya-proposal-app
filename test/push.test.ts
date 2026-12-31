import { afterEach, describe, expect, it, vi } from "vitest"
import { isPushAddress } from "@/lib/push"

afterEach(() => vi.unstubAllEnvs())

describe("where a push message may go", () => {
  it("accepts the services of the browser makers", () => {
    for (const address of ["https://fcm.googleapis.com/fcm/send/abc:def", "https://jmt17.google.com/fcm/send/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/QF", "https://wns2-am3p.notify.windows.com/w/?token=x"])
      expect([address, isPushAddress(address)]).toEqual([address, true])
  })
  it("refuses every other address, so nobody can make the server call something else", () => {
    vi.stubEnv("VERCEL", "1")
    for (const address of ["", "x", "http://fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x", "https://a:b@fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.example/x", "https://evilgoogleapis.com/x", "https://localhost/x", "http://localhost:54402/push/x", "https://127.0.0.1/x", "http://169.254.169.254/latest/meta-data", "file:///etc/passwd"])
      expect([address, isPushAddress(address)]).toEqual([address, false])
  })
  it("lets the stand-in on this computer through, but only outside Vercel", () => {
    vi.stubEnv("VERCEL", ""); expect(isPushAddress("http://localhost:54402/push/x")).toBe(true)
  })
})
