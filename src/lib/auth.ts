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
  // No answer from Supabase is not the same as being signed out.
  if (error && (!error.status || error.status >= 500) && error.name !== "AuthSessionMissingError") throw new Error(`Checking the session failed: ${error.message}`)
  if (error || !data.user) return null
  const { data: profile, error: problem } = await db
    .from("profiles").select("id,email,full_name,role").eq("id", data.user.id).maybeSingle()
  if (problem) throw new Error(`Reading the account failed: ${problem.message}`)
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
  if (!me) throw new AppError("You are signed out. Sign in again in this tab. What you typed is kept.")
  if (role && me.role !== role) {
    throw new AppError(role === "approver" ? "Only an approver can do this." : "Only a salesperson can do this.")
  }
  return me
}
