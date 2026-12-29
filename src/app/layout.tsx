import type { Metadata, Viewport } from "next"
import { GeistSans } from "geist/font/sans"
import { themeScript } from "@/components/layout/theme-script"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import "./globals.css"

export const metadata: Metadata = {
  title: { default: "Koya Proposals", template: "%s | Koya Proposals" },
  description: "Turn call notes into client proposals, with approval before anything is sent.",
  robots: { index: false, follow: false },
}
export const viewport: Viewport = { themeColor: "#0a0a0a" }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} dark`} style={{ colorScheme: "dark" }} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body className="font-sans">
        <TooltipProvider>{children}</TooltipProvider>
        <Toaster position="bottom-right" />
      </body>
    </html>
  )
}
