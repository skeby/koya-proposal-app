import "server-only"
import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import { env } from "@/lib/env"
import { AppError } from "@/lib/errors"

let client: SupabaseClient | undefined

/** The server's own connection. It skips the read policies, so it never leaves this folder's callers. */
export function adminClient() {
  client ??= createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SECRET_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  return client
}

/** Postgres refuses NUL and half an emoji, which a text cut to length can end with. One bad character must not lose a save. */
const storable = (args: Record<string, unknown>) =>
  JSON.parse(JSON.stringify(args, (_, v) => (typeof v === "string" ? v.toWellFormed().replaceAll("\0", "") : v))) as Record<string, unknown>

/** Calls one of the database functions. Messages raised as KOYA1 are written for people. */
export async function rpc<T = void>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await adminClient().rpc(name, storable(args))
  if (error) {
    if (error.code === "KOYA1") throw new AppError(error.message)
    throw new Error(`Database function ${name} failed: ${error.message}`)
  }
  return data as T
}
