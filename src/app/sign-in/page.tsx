import { FileCheckIcon } from "lucide-react"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { SignInForm } from "@/components/sign-in-form"
import { getMe } from "@/lib/auth"

export const metadata: Metadata = { title: "Sign in" }

export default async function SignInPage() {
  if (await getMe()) redirect("/proposals")
  return (
    <main className="flex min-h-svh items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <FileCheckIcon className="mb-6 size-8" aria-hidden />
        <h1 className="text-2xl font-semibold tracking-tight">Koya Proposals</h1>
        <p className="text-muted-foreground mt-2 mb-8 text-sm">Turn call notes into a client proposal, approved by a person before it is sent.</p>
        <SignInForm />
      </div>
    </main>
  )
}
