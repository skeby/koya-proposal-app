import "server-only"
import { cache } from "react"
import { redirect } from "next/navigation"
import { userClient } from "@/lib/supabase/server"
import { AppError } from "@/lib/errors"
import type { Profile, Role } from "@/lib/types"

/** The signed-in person, checked with Supabase once per request. */
export const getMe = cache(async (): Promise<Profile | null> => {
  const db = await userClient()
  const { data, error } = await db.auth.getUser()
  if (error || !data.user) return null
  const { data: profile } = await db
    .from("profiles").select("id,email,full_name,role").eq("id", data.user.id).maybeSingle()
  // An account without a role has no access yet.
  return profile?.role ? (profile as Profile) : null
})

/** For pages: sends signed-out visitors to the sign-in page. */
export async function pageUser(): Promise<Profile> {
  const me = await getMe()
  if (!me) redirect("/sign-in")
  return me
}

/** For actions: refuses instead of redirecting. The database checks the role again. */
export async function actionUser(role?: Role): Promise<Profile> {
  const me = await getMe()
  if (!me) throw new AppError("Your session ended. Sign in again, then retry.")
  if (role && me.role !== role) {
    throw new AppError(role === "approver" ? "Only an approver can do this." : "Only a salesperson can do this.")
  }
  return me
}
