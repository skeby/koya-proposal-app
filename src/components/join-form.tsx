"use client"

import { EyeIcon, EyeOffIcon } from "lucide-react"
import { useActionState, useState } from "react"
import { choosePassword } from "@/app/actions"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { MIN_PASSWORD } from "@/lib/limits"

export function JoinForm({ token, email }: { token: string; email: string }) {
  const [error, action, busy] = useActionState(choosePassword, null)
  // Kept here, because a form is emptied after its action, and a refused password should stay to be corrected.
  const [password, setPassword] = useState(""), [shown, setShown] = useState(false)
  return (
    <form action={action} className="grid gap-5">
      <input type="hidden" name="token" value={token} />
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      {/* The address is only here to be read, and for password managers. The server takes it from the link. */}
      <div className="grid gap-2"><Label htmlFor="email">Email</Label><Input id="email" type="email" autoComplete="username" readOnly value={email} className="text-muted-foreground" /></div>
      <div className="grid gap-2"><Label htmlFor="password">Password</Label>
        <div className="relative">
          <Input id="password" name="password" type={shown ? "text" : "password"} autoComplete="new-password" required autoFocus minLength={MIN_PASSWORD} className="pr-10" value={password} onChange={(e) => setPassword(e.target.value)} aria-describedby="password-hint" />
          <Button type="button" variant="ghost" size="icon" className="absolute top-0 right-0 size-9" aria-label={shown ? "Hide the password" : "Show the password"} onClick={() => setShown(!shown)}>{shown ? <EyeOffIcon /> : <EyeIcon />}</Button>
        </div>
        <p id="password-hint" className="text-muted-foreground text-xs">At least {MIN_PASSWORD} characters. Do not use one from another site.</p></div>
      <Button type="submit" disabled={busy}>{busy && <Spinner />}Save and sign in</Button>
    </form>
  )
}
