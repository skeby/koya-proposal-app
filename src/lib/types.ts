import type { Permission } from "@/lib/permissions"
import type { Stage } from "@/lib/approval"
import type { FieldKey, SectionKey } from "@/lib/proposal/fields"

export type Status = "draft" | "in_review" | "approved" | "sending" | "sent" | "delivery_failed"
export type Intake = Record<FieldKey, string>
export type Sections = Partial<Record<SectionKey, string>>
/** What an approver decides on and what the client receives. */
export type Content = { intake: Intake; sections: Sections }

/** A named set of permissions. The app never checks the name, only what the role allows. */
export type Role = { key: string; name: string; position: number; permissions: Permission[] }
export type Profile = { id: string; email: string; full_name: string; role: string | null }
/** `invited_role`: the role someone who was added gets once they have chosen a password. `invited_at`: when that email went out, or null if it did not. */
export type TeamMember = Profile & { invited_role: string | null; invited_at: string | null }
export type NotificationKind = "submitted" | "approved" | "changes_requested" | "not_delivered" | "pdf_failed" | "reminder" | "stuck"
/** Someone else did something that this person should know. */
export type Notification = { id: number; proposal_id: string; kind: NotificationKind; actor_id: string | null; note: string | null; created_at: string; read_at: string | null }
/** The person who is signed in, with what their role allows. */
export type Me = Omit<Profile, "role"> & { role: string; permissions: Permission[] }

/** Someone the app may email. Saved when their first proposal is approved, or by hand. */
export type Client = { id: string; client_name: string; company_name: string; email: string; saved_at: string }

export type InputCheck = {
  enough_detail: boolean
  questions: { field: string; question: string }[]
  conflicts: { topic: string; form_says: string; material_says: string }[]
  instructions_in_material: boolean
  inputs_hash: string
  at: string
}

export type RunError = { step: string; kind: string; message: string; at: string }

export type OldName = { field: "company_name" | "client_name" | "salesperson_name"; was: string }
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
  /** Names the form had before. */
  old_names: OldName[]
  run_id: string | null
  run_kind: string | null
  run_started_at: string | null
  last_error: RunError | null
  submitted_at: string | null
  returned_at: string | null
  /** How often it was sent for approval, the stages it was sent with, and the one it is in, counted from 1. */
  round: number
  stages: Stage[] | null
  stage: number | null
  created_at: string
  updated_at: string
}

/** A proposal in a list, without the long texts, as `private.list_row` gives it. */
export type ProposalRow = Pick<Proposal, "id" | "owner_id" | "status" | "company_name" | "client_name" | "updated_at" | "submitted_at" | "returned_at" | "last_error" | "run_id" | "run_started_at" | "stage" | "stages"> & {
  /** Names: whose it is, and who was asked to decide the stage it is in. Nobody unless it is in review. */
  owner: string; asked: string[]
  /** The line with the price as it stands in the form. */
  price: string | null
  /** Whether the person who asked for the list needs to act on it. */
  waiting: boolean
  /** How its newest email and PDF went. */
  delivery: Pick<Delivery, "outcome" | "error" | "last_attempt_at" | "pdf_path" | "pdf_error"> | null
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
  author_kind: "ai" | "person"
  author_id: string
  /** "rename": code swapped a name that changed in the form. "form": the words of the form, to write on by hand. */
  source: "draft" | "regenerate" | "edit" | "restore" | "rename" | "form"
  instruction: string | null
  inputs_hash: string
  /** The form this text was written from, and which files. Null for text from before this was kept. */
  inputs: (Partial<Intake> & { material?: string }) | null
  created_at: string
}

export type Approval = {
  id: string
  revision: number
  decision: "approved" | "changes_requested"
  comment: string | null
  /** Null for decisions from before there were stages. */
  round: number | null
  stage: number | null
  stage_name: string | null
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
  /** The names of who did it and of the client, if they are still there. */
  actor: string | null
  company: string | null
}
