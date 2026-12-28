import { NextResponse } from "next/server"
import { userClient } from "@/lib/supabase/server"

/** A plain form post, so signing out works at once, also while Claude is still writing. */
export async function POST(request: Request) {
  await (await userClient()).auth.signOut()
  return NextResponse.redirect(new URL("/sign-in", request.url), 303)
}
