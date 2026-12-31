import { FileCheckIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { JoinForm } from "@/components/join-form"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { rpc } from "@/lib/supabase/admin"
import { hashOf } from "@/lib/team"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Choose a password", robots: { index: false, follow: false } }

/** Where the link in an invitation leads. Opening it changes nothing, because some mail programs open every link to check it. */
export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const person = await rpc<{ name: string; email: string; invited: boolean } | null>("open_invite", { p_token_hash: hashOf(token) })
  return (
    <main className="bg-muted/40 dark:bg-background flex min-h-svh items-center justify-center p-6 md:p-10">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <p className="flex items-center gap-2 self-center font-medium"><FileCheckIcon className="size-5" aria-hidden />Koya Proposals</p>
        <Card>
          <CardHeader className="text-center">
            <CardTitle className="text-xl [overflow-wrap:anywhere]">{!person ? "This link does not work any more" : person.invited ? `Welcome, ${person.name}` : "Choose a new password"}</CardTitle>
            <CardDescription className="text-balance">{!person ? "It was already used, or it is too old. If you have a password, sign in with it. Otherwise ask whoever added you for a new link."
              : person.invited ? "Choose a password to start." : "You are signed out everywhere else when you save it."}</CardDescription>
          </CardHeader>
          <CardContent>{person ? <JoinForm token={token} email={person.email} /> : <Button asChild className="w-full"><Link href="/sign-in">Sign in</Link></Button>}</CardContent>
        </Card>
      </div>
    </main>
  )
}
