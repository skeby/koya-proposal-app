import { log } from "@/lib/log"

/** The first line of a run: what this app is connected to, by address, and which optional settings are on. Never a key. */
export function started() {
  const host = (url: string | undefined) => { try { return new URL(url ?? "").host } catch { return "not set" } }
  const on = (...names: string[]) => (names.every((n) => process.env[n]?.trim()) ? "on" : "off")
  log("info", "app.started", {
    node: process.version, mode: process.env.NODE_ENV,
    database: host(process.env.NEXT_PUBLIC_SUPABASE_URL), ai: host(process.env.ANTHROPIC_BASE_URL || "https://api.anthropic.com"), email: host(process.env.RESEND_BASE_URL || "https://api.resend.com"),
    alert_email: on("ALERT_EMAIL"), alert_channel: on("ALERT_WEBHOOK_URL"), push: on("VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"), daily_check: on("CRON_SECRET"),
  })
}
