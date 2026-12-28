import type { FieldKey, SectionKey } from "@/lib/proposal/fields"

export type Role = "salesperson" | "approver"
export type Status = "draft" | "in_review" | "approved" | "sending" | "sent" | "delivery_failed"
export type Intake = Record<FieldKey, string>
export type Sections = Partial<Record<SectionKey, string>>
/** What an approver decides on and what the client receives. */
export type Content = { intake: Intake; sections: Sections }

export type Profile = { id: string; email: string; full_name: string; role: Role }

export type InputCheck = {
  enough_detail: boolean
  questions: { field: string; question: string }[]
  conflicts: { topic: string; form_says: string; material_says: string }[]
  instructions_in_material: boolean
  inputs_hash: string
  at: string
}

export type RunError = { step: string; kind: string; message: string; at: string }

export type Proposal = {
  id: string
  owner_id: string
  status: Status
  intake: Intake
  company_name: string
  client_name: string
  client_email: string
  revision: number
  inputs_hash: string
  input_check: InputCheck | null
  run_id: string | null
  run_kind: string | null
  run_started_at: string | null
  last_error: RunError | null
  submitted_at: string | null
  returned_at: string | null
  created_at: string
  updated_at: string
}

export type Material = {
  id: string
  kind: "paste" | "file"
  name: string
  size_bytes: number | null
  content: string
  created_at: string
}

export type SectionVersion = {
  id: string
  section: SectionKey
  version: number
  content: string
  author_kind: "claude" | "person"
  author_id: string
  source: "draft" | "regenerate" | "edit" | "restore"
  instruction: string | null
  inputs_hash: string
  created_at: string
}

export type Approval = {
  id: string
  revision: number
  decision: "approved" | "changes_requested"
  comment: string | null
  content: Content
  decided_by: string
  decided_at: string
}

export type Delivery = {
  id: string
  proposal_id: string
  approval_id: string
  token: string
  link_enabled: boolean
  to_email: string
  pdf_path: string | null
  pdf_error: string | null
  outcome: "unknown" | "rejected" | "sent" | "bounced" | null
  resend_id: string | null
  error: string | null
  attempts: number
  first_attempt_at: string | null
  last_attempt_at: string | null
  sent_at: string | null
  delivered_at: string | null
  complained_at: string | null
  created_at: string
}

export type Event = {
  id: number
  proposal_id: string | null
  actor_id: string | null
  type: string
  level: "info" | "error"
  summary: string
  detail: Record<string, unknown>
  created_at: string
}
