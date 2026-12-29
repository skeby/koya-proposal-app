"use client"

import { useActionState } from "react"
import { signIn } from "@/app/actions"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"

export function SignInForm({ next }: { next: string }) {
  const [error, action, busy] = useActionState(signIn, null)
  return (
    <form action={action} className="grid gap-5">
      <input type="hidden" name="next" value={next} />
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <div className="grid gap-2"><Label htmlFor="email">Email</Label><Input id="email" name="email" type="email" autoComplete="username" required autoFocus /></div>
      <div className="grid gap-2"><Label htmlFor="password">Password</Label><Input id="password" name="password" type="password" autoComplete="current-password" required /></div>
      <Button type="submit" disabled={busy}>{busy && <Spinner />}Sign in</Button>
      <p className="text-muted-foreground text-xs">Forgot your password? Ask whoever runs the app to set a new one.</p>
    </form>
  )
}
