// Shows the app's notifications, also while no tab of it is open. It does nothing else: it keeps no pages and answers no requests,
// so it can never show an old version of the app. src/components/browser-notices.ts starts it, src/lib/push.ts sends to it.
self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()))

/** Tabs of the app itself. A client's proposal and the sign-in page do not count. */
const tabs = async () => (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).filter((tab) => !/^\/(p\/|sign-in)/.test(new URL(tab.url).pathname))

self.addEventListener("push", (event) => event.waitUntil((async () => {
  let n = {}
  try { n = event.data.json() } catch {}
  const open = await tabs()
  // Open pages look for themselves what is new, so they are up to date at once.
  for (const tab of open) tab.postMessage({ koya: "look" })
  // Someone who is looking at the app reads it there. Safari wants every message shown, and stops them otherwise.
  const safari = /^((?!chrome|chromium|android).)*safari/i.test(self.navigator.userAgent)
  if (open.some((tab) => tab.focused) && !safari) return
  await self.registration.showNotification(n.title || "Koya Proposals", { body: n.body || "Something changed. Open the app to see it.", tag: n.tag, icon: "/icon-192.png", data: { href: n.href } })
})()))

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const given = event.notification.data?.href
  const href = /^\/(?!\/)/.test(given ?? "") ? given : "/dashboard"
  event.waitUntil((async () => {
    const open = await tabs(), tab = open.find((t) => t.visibilityState === "visible") ?? open[0]
    if (!tab) return self.clients.openWindow(href)
    await tab.focus().catch(() => {})
    // The page goes there itself, so what was typed and not saved yet is kept.
    tab.postMessage({ koya: "open", href })
  })())
})
