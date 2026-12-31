/**
 * The browser's own notifications: whether they can be shown, and this browser's own switch. The switch is kept in this
 * browser and not with the account, because the permission is too. Storage can be blocked, so it never has to work.
 *
 * Most browsers can also get them while the app is closed (web push): public/sw.js shows them and the server sends them. A
 * browser that cannot do that, or a server without keys, falls back to what an open tab can do by itself.
 */
const OFF = "koya_browser_notices_off", LATER = "koya_browser_notices_later"
let key: string | null = null, push = false
const listeners = new Set<() => void>()
/** The answers below can change a moment after the page opened, once the browser has its address. */
export function onNoticesChange(tell: () => void) { listeners.add(tell); return () => void listeners.delete(tell) }

/** Whether this browser could get them while the app is closed. */
const canPush = () => key !== null && "serviceWorker" in navigator && "PushManager" in window
/** Browsers on Android can be asked, but then refuse to let a page show one itself. */
export const browserPermission = () => (typeof Notification === "undefined" || (/android/i.test(navigator.userAgent) && !canPush()) ? "missing" : Notification.permission)
export function browserNoticesOn() {
  if (browserPermission() !== "granted") return false
  try { return localStorage.getItem(OFF) !== "1" } catch { return true }
}
/** The server sends them to this browser, so no tab has to look for them. */
export const pushOn = () => push && browserNoticesOn()

/** Whether to offer them: nobody asked in this browser yet, and nobody said "Not now". */
export function offerBrowserNotices() {
  if (browserPermission() !== "default") return false
  try { return localStorage.getItem(LATER) !== "1" } catch { return true }
}
export function notNow() { try { localStorage.setItem(LATER, "1") } catch {} }

const bytes = (text: string) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))
/** Gets an address for this browser from its maker, and tells the server that it is this person's. */
async function startPush(): Promise<boolean> {
  push = false
  if (!key || !canPush()) return false
  try {
    const manager = (await navigator.serviceWorker.register("/sw.js")).pushManager
    await navigator.serviceWorker.ready
    let given = await manager.getSubscription()
    // Made for another key of the server, which can no longer send to it.
    const madeFor = given?.options.applicationServerKey
    if (given && madeFor && new Uint8Array(madeFor).join() !== bytes(key).join()) { await given.unsubscribe(); given = null }
    given ??= await manager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) })
    push = (await fetch("/push", { method: "POST", redirect: "manual", headers: { "content-type": "application/json" }, body: JSON.stringify(given) })).ok
  } catch { /* A private window, a browser without the service, or no connection. An open tab does the work then. */ }
  return push
}
/** Each time the app is opened: the address can change, and so can the person who is signed in. */
export async function keepPush(serverKey: string | null) {
  key = serverKey
  if (browserNoticesOn()) await startPush()
  listeners.forEach((tell) => tell())
}

/** Call it from a click on something that says so. A browser asks once, and after "Block" the app can never ask again. */
export async function turnOnBrowserNotices(): Promise<boolean> {
  if (browserPermission() === "default") await Notification.requestPermission()
  try { localStorage.removeItem(OFF) } catch {}
  if (!browserNoticesOn()) return false
  const closed = await startPush(), title = "Push notifications are on", body = `You get them while the app is ${closed ? "closed too" : "open"}.`
  if (!closed) return showNotice(title, body, "koya-on")
  await (await navigator.serviceWorker.ready).showNotification(title, { body, tag: "koya-on", icon: "/icon-192.png" }).catch(() => {})
  return true
}
export async function turnOffBrowserNotices() {
  try { localStorage.setItem(OFF, "1") } catch {}
  push = false
  await fetch("/push", { method: "DELETE", redirect: "manual" }).catch(() => {})
  if ("serviceWorker" in navigator) await navigator.serviceWorker.getRegistration().then((app) => app?.pushManager?.getSubscription()).then((given) => given?.unsubscribe()).catch(() => {})
}

/** From an open tab. The same tag in several tabs shows one notification. On some phones a page may not show any, and throws. */
export function showNotice(title: string, body: string, tag: string, open?: () => void): boolean {
  try {
    const shown = new Notification(title, { body, tag })
    shown.onclick = () => { window.focus(); open?.(); shown.close() }
    return true
  } catch { return false }
}
