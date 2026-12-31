import "server-only"
import { cache } from "react"
import { redirect } from "next/navigation"
import { userClient } from "@/lib/supabase/server"
import { AppError } from "@/lib/errors"
import { can, type Permission } from "@/lib/permissions"
import type { Me, Role } from "@/lib/types"

/** The signed-in person, checked with Supabase once per request. */
export const getMe = cache(async (): Promise<Me | null> => {
  const db = await userClient()
  const { data, error } = await db.auth.getUser()
  // No answer from Supabase is not the same as being signed out.
  if (error && (!error.status || error.status >= 500) && error.name !== "AuthSessionMissingError") throw new Error(`Checking the session failed: ${error.message}`)
  if (error || !data.user) return null
  const [profile, roles] = await Promise.all([
    db.from("profiles").select("id,email,full_name,role").eq("id", data.user.id).maybeSingle(), db.from("roles").select("*"),
  ])
  const problem = profile.error ?? roles.error
  if (problem) throw new Error(`Reading the account failed: ${problem.message}`)
  // An account without a role has no access yet.
  const role = (roles.data as Role[]).find((r) => r.key === profile.data?.role)
  if (!profile.data || !role) return null
  const { id, email, full_name } = profile.data
  return { id, email, full_name, role: role.name, permissions: role.permissions }
})

/** For pages: sends signed-out visitors to the sign-in page. */
export async function pageUser(): Promise<Me> {
  const me = await getMe()
  if (!me) redirect("/sign-in")
  return me
}

const REFUSED: Record<Permission, string> = {
  write_proposals: "Your role cannot write or send proposals.", see_all_proposals: "Your role cannot see other people's proposals.",
  approve_proposals: "Your role cannot approve proposals.", manage_clients: "Your role cannot add or remove clients.", run_drills: "Your role cannot run failure drills.",
  delete_proposals: "Your role cannot delete other people's proposals.", see_team: "Your role cannot see the team.", manage_team: "Your role cannot add people or change roles.", set_approval_flow: "Your role cannot change the approval flow.",
}

/** For actions: refuses instead of redirecting. The database checks the permission again. */
export async function actionUser(permission?: Permission): Promise<Me> {
  const me = await getMe()
  if (!me) throw new AppError("You are signed out. Sign in again in this tab. What you typed is kept.")
  if (permission && !can(me, permission)) throw new AppError(REFUSED[permission])
  return me
}
