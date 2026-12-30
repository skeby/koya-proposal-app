/**
 * The browser's own notifications: whether they can be shown, and this browser's own switch. The switch is kept in this
 * browser and not with the account, because the permission is too. Storage can be blocked, so it never has to work.
 */
const OFF = "koya_browser_notices_off", LATER = "koya_browser_notices_later"
/** Browsers on Android can be asked, but then refuse to let a page show one. */
export const browserPermission = () => (typeof Notification === "undefined" || /android/i.test(navigator.userAgent) ? "missing" : Notification.permission)
export function browserNoticesOn() {
  if (browserPermission() !== "granted") return false
  try { return localStorage.getItem(OFF) !== "1" } catch { return true }
}
export function setBrowserNotices(on: boolean) { try { if (on) localStorage.removeItem(OFF); else localStorage.setItem(OFF, "1") } catch {} }

/** Whether to offer them: nobody asked in this browser yet, and nobody said "Not now". */
export function offerBrowserNotices() {
  if (browserPermission() !== "default") return false
  try { return localStorage.getItem(LATER) !== "1" } catch { return true }
}
export function notNow() { try { localStorage.setItem(LATER, "1") } catch {} }

/** Call it from a click on something that says so. A browser asks once, and after "Block" the app can never ask again. */
export async function turnOnBrowserNotices(): Promise<boolean> {
  if (browserPermission() === "default") await Notification.requestPermission()
  setBrowserNotices(true)
  return browserNoticesOn() && showNotice("Desktop notifications are on", "You will see new ones here while the app is open.", "koya-on")
}

/** The same tag in several tabs shows one notification. On some phones a page may not show any, and throws. */
export function showNotice(title: string, body: string, tag: string, open?: () => void): boolean {
  try {
    const shown = new Notification(title, { body, tag })
    shown.onclick = () => { window.focus(); open?.(); shown.close() }
    return true
  } catch { return false }
}
