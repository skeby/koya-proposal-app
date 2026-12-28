import { CircleAlertIcon, CircleCheckIcon, ClockIcon, PencilIcon, SendIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { STATUS } from "@/lib/proposal/status"
import type { Status } from "@/lib/types"
import { cn } from "@/lib/utils"

const ICON = { draft: PencilIcon, in_review: ClockIcon, approved: CircleCheckIcon, sending: ClockIcon, sent: SendIcon, delivery_failed: CircleAlertIcon }
const TONE = { neutral: "text-muted-foreground", warning: "text-warning", success: "text-success", error: "text-destructive" }

export function StatusBadge({ status }: { status: Status }) {
  const Icon = ICON[status]
  const { label, tone } = STATUS[status]
  return <Badge variant="outline" className="shrink-0"><Icon className={cn(TONE[tone])} aria-hidden />{label}</Badge>
}
