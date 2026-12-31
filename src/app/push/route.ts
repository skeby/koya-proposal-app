import { z } from "zod"
import { getMe } from "@/lib/auth"
import { logError } from "@/lib/log"
import { forgetBrowser, isPushAddress, rememberBrowser } from "@/lib/push"

const Browser = z.object({
  endpoint: z.string().max(1000).refine(isPushAddress),
  keys: z.object({ p256dh: z.string().regex(/^[\w-]{80,96}={0,2}$/), auth: z.string().regex(/^[\w-]{16,38}={0,2}$/) }),
})

/** A browser that may show notifications says where it can be reached. A plain request, like /pulse, so it never waits behind a draft. */
export async function POST(request: Request) {
  try {
    const me = await getMe()
    if (!me) return Response.json({ error: "Signed out" }, { status: 401 })
    const given = Browser.safeParse(await request.json().catch(() => null))
    if (!given.success) return Response.json({ error: "Not a browser" }, { status: 400 })
    await rememberBrowser(me.id, { endpoint: given.data.endpoint, ...given.data.keys })
    return new Response(null, { status: 204 })
  } catch (error) {
    logError("push.remember", error)
    return Response.json({ error: "Not available" }, { status: 503 })
  }
}

/** Switched off in this browser. */
export async function DELETE() {
  await forgetBrowser()
  return new Response(null, { status: 204 })
}
