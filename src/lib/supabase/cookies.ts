/**
 * The session stays out of reach of scripts in the page, because only the server uses it, and never travels
 * over plain http on the live address. Supabase's own defaults allow both.
 */
export const cookieOptions = { httpOnly: true, secure: Boolean(process.env.VERCEL), sameSite: "lax", path: "/" } as const
