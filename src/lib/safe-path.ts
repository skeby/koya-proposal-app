/** Where to go after signing in. Only a page of this app, never an address from outside. */
export function safePath(next: unknown): string {
  if (typeof next !== "string" || !next.startsWith("/")) return "/dashboard"
  const url = new URL(next, "http://app.invalid")
  // "/.//evil.example" is on this host, but becomes "//evil.example", which a browser reads as another site.
  return url.host === "app.invalid" && !/^\/(?:\/|sign-)/.test(url.pathname) ? url.pathname + url.search : "/dashboard"
}
