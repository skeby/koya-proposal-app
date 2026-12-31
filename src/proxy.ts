import { createServerClient } from "@supabase/ssr"
import { NextResponse, type NextRequest } from "next/server"
import { cookieOptions } from "@/lib/supabase/cookies"

/** Keeps the session fresh and sends signed-out visitors to sign in. Pages and actions check again. */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request })
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  if (!url || !key) return response

  const supabase = createServerClient(url, key, {
    cookieOptions,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value } of list) request.cookies.set(name, value)
        response = NextResponse.next({ request })
        for (const { name, value, options } of list) response.cookies.set(name, value, options)
      },
    },
  })
  const { data } = await supabase.auth.getClaims()
  const signedIn = Boolean(data?.claims)
  const path = request.nextUrl.pathname
  // Actions answer for themselves, so the page can say the session ended and keep what was typed.
  if (signedIn || path === "/sign-in" || path === "/sign-out" || path.startsWith("/join/") || request.headers.has("next-action")) return response
  const to = new URL("/sign-in", request.url)
  if (path !== "/" && path !== "/dashboard") to.searchParams.set("next", path)
  const redirect = NextResponse.redirect(to)
  for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie)
  return redirect
}

// The client page, the Resend webhook and static files need no session. A browser refuses sw.js if it is sent on to the sign-in page.
export const config = { matcher: ["/((?!p/|api/|_next/|favicon.ico|icon.svg|icon-\\d+.png|app.webmanifest|sw.js|robots.txt).*)"] }
