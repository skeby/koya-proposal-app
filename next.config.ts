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
  // Files up to 4 MB, plus the form around them. Vercel itself stops requests at 4.5 MB.
  experimental: { serverActions: { bodySizeLimit: "4.4mb" } },
  serverExternalPackages: ["@react-pdf/renderer", "mammoth"],
  outputFileTracingIncludes: { "/*": ["./assets/fonts/*.ttf"] },
  async headers() {
    return [
      { source: "/:path*", headers },
      { source: "/p/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }, { key: "Referrer-Policy", value: "no-referrer" }] },
    ]
  },
  async redirects() {
    return [{ source: "/", destination: "/dashboard", permanent: false }]
  },
}

export default config
