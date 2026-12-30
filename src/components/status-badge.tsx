import { BadgeCheckIcon, ClockIcon, LoaderCircleIcon, OctagonXIcon, PencilLineIcon, SendIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { STATUS } from "@/lib/proposal/status"
import type { Status } from "@/lib/types"
import { cn } from "@/lib/utils"

export const STATUS_ICON = { draft: PencilLineIcon, in_review: ClockIcon, approved: BadgeCheckIcon, sending: LoaderCircleIcon, sent: SendIcon, delivery_failed: OctagonXIcon }
const TONE = { neutral: "text-muted-foreground", warning: "text-warning", success: "text-success", error: "text-destructive" }

export function StatusBadge({ status }: { status: Status }) {
  const Icon = STATUS_ICON[status]
  const { label, tone } = STATUS[status]
  return <Badge variant="outline" className="shrink-0"><Icon className={cn(TONE[tone])} aria-hidden />{label}</Badge>
}
