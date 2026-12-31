import type { NextConfig } from "next"

const headers = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  // No other site may frame the app, take over its forms or change where its links point. Scripts are not limited here.
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; form-action 'self'; base-uri 'self'; object-src 'none'" },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
]

const config: NextConfig = {
  poweredByHeader: false,
  experimental: {
    // Files up to 4 MB, plus the form around them. Vercel itself stops requests at 4.5 MB.
    serverActions: { bodySizeLimit: "4.4mb" },
    // A page someone just left comes back at once for 30 seconds. Saving anything empties this, and so does a change by
    // someone else, which every open page looks for. Every decision is checked again on the server, so an old page can
    // show an old state but never act on it.
    staleTimes: { dynamic: 30 },
  },
  serverExternalPackages: ["@react-pdf/renderer", "mammoth"],
  outputFileTracingIncludes: { "/*": ["./assets/fonts/*.ttf"] },
  async headers() {
    return [
      { source: "/:path*", headers },
      // Whoever has one of these addresses can use it, so it is kept out of search engines and never passed on to another site.
      ...["/p/:path*", "/join/:path*"].map((source) => ({ source, headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }, { key: "Referrer-Policy", value: "no-referrer" }] })),
    ]
  },
  async redirects() {
    return [{ source: "/", destination: "/dashboard", permanent: false }]
  },
}

export default config
