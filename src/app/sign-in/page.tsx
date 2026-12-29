import { FileCheckIcon } from "lucide-react"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { SignInForm } from "@/components/sign-in-form"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { getMe } from "@/lib/auth"
import { safePath } from "@/lib/safe-path"

export const metadata: Metadata = { title: "Sign in" }

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const next = safePath((await searchParams).next)
  if (await getMe()) redirect(next)
  return (
    <main className="bg-muted/40 dark:bg-background flex min-h-svh items-center justify-center p-6 md:p-10">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <p className="flex items-center gap-2 self-center font-medium"><FileCheckIcon className="size-5" aria-hidden />Koya Proposals</p>
        <Card>
          <CardHeader className="text-center">
            <CardTitle className="text-xl">Sign in</CardTitle>
            <CardDescription className="text-balance">Turn call notes into a client proposal, approved by a person before it is sent.</CardDescription>
          </CardHeader>
          <CardContent><SignInForm next={next} /></CardContent>
        </Card>
      </div>
    </main>
  )
}
