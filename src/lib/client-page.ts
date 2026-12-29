import "server-only"
import { rpc } from "@/lib/supabase/admin"
import type { Content } from "@/lib/types"

/** The approved version behind a private link, or null when the link is wrong, off or not sent yet. */
export async function clientPage(token: string) {
  if (!/^[0-9a-f]{64}$/.test(token)) return null
  return rpc<{ content: Content; pdf_path: string | null; newer: boolean } | null>("client_page", { p_token: token })
}
