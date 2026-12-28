/** Where to go after signing in. Only a page of this app, never an address from outside. */
export function safePath(next: unknown): string {
  if (typeof next !== "string" || !next.startsWith("/")) return "/dashboard"
  const url = new URL(next, "http://app.invalid")
  return url.host === "app.invalid" && !url.pathname.startsWith("/sign-") ? url.pathname + url.search : "/dashboard"
}
