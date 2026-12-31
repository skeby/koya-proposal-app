import { NextResponse } from "next/server"
import { forgetBrowser } from "@/lib/push"
import { userClient } from "@/lib/supabase/server"

/**
 * A plain form post, so signing out works at once, also while Claude is still writing.
 * "local" ends this session only. The default ends all of them, which signs out everyone who shares the account.
 */
export async function POST(request: Request) {
  // Nobody should see notifications in a browser they signed out of.
  await forgetBrowser()
  await (await userClient()).auth.signOut({ scope: "local" })
  return NextResponse.redirect(new URL("/sign-in", request.url), 303)
}
