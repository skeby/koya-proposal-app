"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { z } from "zod"
import { MAX_STAGES, type Stage } from "@/lib/approval"
import { AIError, drillError } from "@/lib/ai/client"
import { readNotes } from "@/lib/ai/notes"
import { checkInputs, rewriteSection, writeDraft } from "@/lib/ai/write"
import { actionUser, getMe } from "@/lib/auth"
import { addressesInNotes, getApprovals, getDeliveries, getDelivery, getMaterials, getProposal, getRoles, getSections } from "@/lib/data"
import { alertFailure, createPdf, guarded, sendProposal } from "@/lib/delivery"
import { askResend, type DeliveryCheck } from "@/lib/email/reports"
import { again } from "@/lib/again"
import { AppError, messageFor, type Result } from "@/lib/errors"
import { notifyLater } from "@/lib/notify"
import { MAX_FILE_BYTES, MAX_NOTES_CHARS } from "@/lib/limits"
import { log, logError, short } from "@/lib/log"
import { checkedText, readFileText } from "@/lib/materials"
import { buildFill, type Fill, type Source } from "@/lib/notes/fill"
import { sectionsFromForm } from "@/lib/proposal/by-hand"
import { cleanText, FIELDS, intakeSchema, SECTION_KEYS, SECTION_TITLE, type SectionKey } from "@/lib/proposal/fields"
import { renameIn } from "@/lib/proposal/names"
import { CURRENCIES } from "@/lib/proposal/price"
import { checkSections, pointsToCheck, sectionText } from "@/lib/proposal/review"
import { refuse } from "@/lib/proposal/terms"
import { forgetBrowser } from "@/lib/push"
import { safePath } from "@/lib/safe-path"
import { adminClient, rpc } from "@/lib/supabase/admin"
import { userClient } from "@/lib/supabase/server"
import { hashOf, mailLink, newToken, passwordProblem } from "@/lib/team"
import { today } from "@/lib/today"
import type { Me } from "@/lib/types"

/** Runs an action and turns any error into a message for the screen. */
async function attempt<T>(work: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await work() }
  } catch (error) {
    return { ok: false, message: messageFor(error) }
  }
}

const refresh = () => revalidatePath("/", "layout")
const sectionKey = z.enum(SECTION_KEYS as [SectionKey, ...SectionKey[]])

function parseIntake(input: unknown) {
  const parsed = intakeSchema.safeParse(input)
  if (!parsed.success) throw new AppError(parsed.error.issues[0].message)
  return parsed.data
}

// ---------- session ----------

export async function signIn(_: string | null, form: FormData): Promise<string | null> {
  const email = String(form.get("email") ?? "").trim()
  const password = String(form.get("password") ?? "")
  if (!email || !password) return "Enter your email and password."
  let failed: string | null = null, me: Me | null = null
  try {
    const { error } = await (await userClient()).auth.signInWithPassword({ email, password })
    if (error) {
      failed = error.status === 429
        ? "Too many attempts. Wait a minute, then try again."
        : error.code === "email_not_confirmed" ? "This account has not been confirmed yet. Ask whoever runs the app to activate it."
        : error.status && error.status < 500 ? "That email and password do not match an account." : "Sign-in is not available right now. Try again in a minute."
      log(error.status && error.status < 500 ? "warn" : "error", "sign_in.refused", { reason: error.message })
    } else if (!(me = await getMe())) {
      log("warn", "sign_in.refused", { reason: "no access" })
      await (await userClient()).auth.signOut()
      failed = "This account has no access. If you were just added, open the link in that email first. Otherwise ask whoever runs the app."
    }
  } catch (error) {
    failed = messageFor(error)
  }
  if (failed) return failed
  log("info", "sign_in.done", { by: short(me?.id) })
  redirect(safePath(form.get("next")))
}

/** The password someone chooses from the link in their email. It proves that they read that address, so they are signed in at once. */
export async function choosePassword(_: string | null, form: FormData): Promise<string | null> {
  const password = String(form.get("password") ?? ""), hash = hashOf(String(form.get("token") ?? ""))
  const problem = passwordProblem(password)
  if (problem) return problem
  let signedIn = false
  try {
    const person = await rpc<{ id: string; email: string } | null>("open_invite", { p_token_hash: hash })
    if (!person) return "This link was already used, or it is too old. Ask for a new one."
    // First the password, then the link is used up. If the second step fails, the same link works for another try.
    const { error } = await adminClient().auth.admin.updateUserById(person.id, { password, email_confirm: true })
    if (error?.code === "weak_password") return "This password is easy to guess. Choose another one."
    if (error) throw new Error(`Saving the password failed: ${error.message}`)
    await rpc("finish_invite", { p_token_hash: hash })
    // Someone else may still be signed in here, and their notifications should not arrive for this person.
    await forgetBrowser()
    signedIn = !(await (await userClient()).auth.signInWithPassword({ email: person.email, password })).error
  } catch (error) {
    return messageFor(error)
  }
  redirect(signedIn ? "/dashboard" : "/sign-in")
}

// ---------- inputs ----------

const notesSchema = z.array(z.object({ name: z.string(), text: z.string() })).max(5, "You can add your notes and up to 4 files.")

/** Notes and files as text, cleaned the same way whether they fill the form or are saved with it. */
function parseNotes(input: unknown): Source[] {
  const parsed = notesSchema.safeParse(input)
  if (!parsed.success) throw new AppError(parsed.error.issues[0].message)
  const notes = parsed.data.filter((n) => n.text.trim()).map((n) => ({ name: cleanText(n.name).slice(0, 120) || "Notes", text: checkedText(n.text, `"${n.name}"`, 1) }))
  const total = notes.reduce((sum, n) => sum + n.text.length, 0)
  if (total > MAX_NOTES_CHARS) throw new AppError(`Your notes and files have ${total.toLocaleString("en")} characters together. The limit is 60,000. Remove a file or shorten the notes.`)
  return notes
}

/** Saves a new proposal, together with the notes it was filled from. */
export async function createProposal(input: unknown, notes: unknown = []): Promise<Result<string>> {
  return attempt(async () => {
    const me = await actionUser("write_proposals")
    const id = await rpc<string>("create_proposal", { p_actor: me.id, p_intake: parseIntake(input), p_notes: parseNotes(notes) })
    refresh()
    return id
  })
}

/** Reads one file for the notes panel. Nothing is stored: there is no proposal to keep it with yet. */
export async function readNotesFile(form: FormData): Promise<Result<Source>> {
  return attempt(async () => {
    await actionUser("write_proposals")
    const { name, bytes } = await fileFrom(form)
    return { name, text: await readFileText(name, bytes) }
  })
}

/** Sorts the notes into the form. Saves nothing, except a record of the Claude call. */
export async function fillFromNotes(input: unknown): Promise<Result<Fill>> {
  return attempt(async () => {
    const me = await actionUser("write_proposals")
    const notes = parseNotes(input)
    if ((notes.map((n) => n.text).join(" ").match(/[\p{L}\p{N}]{2,}/gu)?.length ?? 0) < 5) throw new AppError("There is not enough text here to use. Add a little more.")
    try {
      const reading = await readNotes(me.id, notes)
      return buildFill(reading, notes, { today: today(), salesperson: me.full_name, ours: [me.email, process.env.REPLY_TO ?? "", process.env.EMAIL_FROM ?? ""] })
    } catch (error) {
      if (!(error instanceof AIError)) throw error
      alertFailure({ id: null, company_name: "a new proposal" }, me.id, "Fill from notes", error.message, error.raw)
      throw new AppError(error.message)
    }
  })
}

/** Saves the form. If a name changed, the text follows in the same step. Returns the sections in which it did. */
export async function saveInputs(id: string, revision: number, input: unknown): Promise<Result<string[]>> {
  return attempt(async () => {
    const me = await actionUser("write_proposals")
    const intake = parseIntake(input)
    const [proposal, sections] = await Promise.all([getProposal(id), getSections(id)])
    const texts = Object.fromEntries(Object.values(sections)
      .map((s) => [s.section, renameIn(s.content, proposal.intake, intake)] as const).filter(([key, text]) => text !== sections[key]!.content))
    await rpc("update_intake", { p_actor: me.id, p_id: id, p_intake: intake, p_revision: revision, p_texts: texts })
    refresh()
    return SECTION_KEYS.filter((k) => texts[k]).map((k) => SECTION_TITLE[k])
  })
}

export async function pasteMaterial(id: string, name: string, text: string): Promise<Result> {
  return attempt(async () => {
    const me = await actionUser("write_proposals")
    const title = cleanText(name).replace(/\s+/g, " ").slice(0, 120) || "Pasted notes"
    await rpc("add_material", {
      p_actor: me.id, p_id: id, p_material: crypto.randomUUID(), p_kind: "paste", p_name: title,
      p_size: null, p_content: checkedText(text, "the pasted text", 2), p_path: null,
    })
    refresh()
  })
}

/** Removes a proposal that was never sent, then its stored files. The page moves on by itself, so nothing is refreshed here. */
export async function deleteProposal(id: string): Promise<Result> {
  return attempt(async () => {
    const me = await actionUser()
    const company = await rpc<string>("delete_proposal", { p_actor: me.id, p_id: id })
    for (const bucket of ["materials", "proposal-pdfs"]) {
      const store = adminClient().storage.from(bucket)
      const { data, error } = await store.list(id)
      const failed = error ?? (data?.length ? (await store.remove(data.map((f) => `${id}/${f.name}`))).error : null)
      if (!failed) continue
      await rpc("log_note", {
        p_id: null, p_actor: me.id, p_type: "proposal.files_left", p_summary: `The proposal for ${company} was deleted, but its stored files could not be`,
        p_detail: { step: "storage", raw: failed.message.slice(0, 500), company, path: `${bucket}/${id}` }, p_level: "error",
      })
    }
  })
}

async function fileFrom(form: FormData) {
  const file = form.get("file")
  if (!(file instanceof File)) throw new AppError("Choose a file first.")
  const name = cleanText(file.name).replace(/\s+/g, " ").slice(0, 120) || "File"
  if (file.size > MAX_FILE_BYTES) throw new AppError(`"${name}" is larger than 4 MB. Paste the part that matters instead.`)
  return { name, bytes: new Uint8Array(await file.arrayBuffer()) }
}

export async function uploadMaterial(id: string, form: FormData): Promise<Result> {
  return attempt(async () => {
    const me = await actionUser("write_proposals")
    const { name, bytes } = await fileFrom(form)
    const content = await readFileText(name, bytes)
    const material = crypto.randomUUID()
    const path = `${id}/${material}`
    // Permission is checked by add_material; the file is removed again if it refuses.
    await getProposal(id)
    const store = adminClient().storage.from("materials")
    const { error } = await store.upload(path, bytes, { contentType: "application/octet-stream" })
    if (error) {
      await rpc("log_note", {
        p_id: id, p_actor: me.id, p_type: "material.failed", p_summary: `The file "${name}" could not be stored, so it was not added`,
        p_detail: { step: "storage", raw: error.message.slice(0, 500) }, p_level: "error",
      }).catch((e) => logError("activity.note", e))
      throw new AppError(`"${name}" was read, but saving it failed. Try again, or paste the text.`)
    }
    try {
      await rpc("add_material", {
        p_actor: me.id, p_id: id, p_material: material, p_kind: "file", p_name: name,
        p_size: bytes.length, p_content: content, p_path: path,
      })
    } catch (problem) {
      await store.remove([path])
      throw problem
    }
    refresh()
  })
}

export async function removeMaterial(id: string, material: string): Promise<Result> {
  return attempt(async () => {
    const me = await actionUser("write_proposals")
    const path = await rpc<string | null>("remove_material", { p_actor: me.id, p_id: id, p_material: material })
    if (path) {
      const { error } = await adminClient().storage.from("materials").remove([path])
      if (error) {
        await rpc("log_note", {
          p_id: id, p_actor: me.id, p_type: "material.file_left", p_summary: "The material was removed, but its stored file could not be deleted",
          p_detail: { step: "storage", raw: error.message.slice(0, 500), path }, p_level: "error",
        })
      }
    }
    refresh()
  })
}

// ---------- writing with Claude ----------

type RunOutcome = "written" | "questions"

/** One run at a time. If it fails, the inputs and existing sections stay as they were. */
async function aiRun(
  id: string, kind: "draft" | "check" | SectionKey,
  work: (run: string, me: { id: string }) => Promise<RunOutcome>
): Promise<RunOutcome> {
  const me = await actionUser("write_proposals")
  const run = await rpc<string>("begin_run", { p_actor: me.id, p_id: id, p_kind: kind })
  try {
    if (await rpc<boolean>("take_drill", { p_step: "ai" })) throw drillError()
    return await work(run, me)
  } catch (error) {
    if (error instanceof AppError) {
      await rpc("fail_run", { p_actor: me.id, p_id: id, p_run: run, p_step: "saving", p_error: error.message, p_raw: null }).catch(() => {})
      throw error
    }
    const message = error instanceof AIError ? error.message : "The text could not be saved. Your inputs are safe. Try again in a minute."
    const raw = error instanceof AIError ? error.raw : String(error)
    await rpc("fail_run", {
      p_actor: me.id, p_id: id, p_run: run, p_step: error instanceof AIError ? "ai" : "saving", p_error: message, p_raw: raw,
    }).catch((e) => logError("activity.failed_run", e))
    alertFailure(await getProposal(id), me.id, error instanceof AIError ? "Writing" : "Saving the text", message, raw)
    throw new AppError(message)
  } finally {
    refresh()
  }
}

/** Checks the notes, then writes all six sections. Stops for questions if the notes are too vague. */
export async function generateProposal(id: string, anyway: boolean): Promise<Result<RunOutcome>> {
  return attempt(() =>
    aiRun(id, "draft", async (run, me) => {
      const [proposal, materials] = await Promise.all([getProposal(id), getMaterials(id)])
      const who = { actor: me.id, proposal: id }
      const given = { intake: proposal.intake, materials }
      try {
        const check = await checkInputs(who, given)
        await rpc("save_check", { p_actor: me.id, p_id: id, p_run: run, p_check: check })
        if (!check.enough_detail && !anyway) {
          await rpc("pause_run", { p_actor: me.id, p_id: id, p_run: run })
          return "questions"
        }
      } catch (error) {
        // The check is a help, not a gate. Without it, the draft still goes ahead, unless that would fail the same way.
        if (!(error instanceof AIError) || error.stuck) throw error
        await rpc("log_note", {
          p_id: id, p_actor: me.id, p_type: "check.skipped", p_summary: "The form and the notes could not be compared. The draft goes ahead without it",
          p_detail: { step: "input check", raw: error.raw.slice(0, 500) }, p_level: "error",
        })
      }
      const sections = await writeDraft(who, given)
      // Already written and paid for, so a dropped connection is no reason to lose it.
      await again(() => rpc("save_run", { p_actor: me.id, p_id: id, p_run: run, p_sections: sections, p_instruction: null }))
      return "written"
    })
  )
}

/** Fills the six sections from the form, without the AI, so the salesperson can write them by hand. */
export async function startByHand(id: string): Promise<Result> {
  return attempt(async () => {
    const me = await actionUser("write_proposals")
    const proposal = await getProposal(id)
    await rpc("start_by_hand", { p_actor: me.id, p_id: id, p_revision: proposal.revision, p_sections: sectionsFromForm(proposal.intake) })
    refresh()
  })
}

/** Runs only the check, for when it failed during a draft or the inputs changed since. */
export async function checkProposalInputs(id: string): Promise<Result<RunOutcome>> {
  return attempt(() =>
    aiRun(id, "check", async (run, me) => {
      const [proposal, materials] = await Promise.all([getProposal(id), getMaterials(id)])
      const check = await checkInputs({ actor: me.id, proposal: id }, { intake: proposal.intake, materials })
      await rpc("save_check", { p_actor: me.id, p_id: id, p_run: run, p_check: check })
      await rpc("pause_run", { p_actor: me.id, p_id: id, p_run: run })
      return "questions"
    })
  )
}

export async function regenerateSection(id: string, section: string, instruction: string): Promise<Result<RunOutcome>> {
  return attempt(() => {
    const key = sectionKey.parse(section)
    const ask = cleanText(instruction).slice(0, 1000)
    return aiRun(id, key, async (run, me) => {
      const [proposal, materials, sections] = await Promise.all([getProposal(id), getMaterials(id), getSections(id)])
      if (!sections[key]) throw new AppError("Generate the proposal first.")
      const text = await rewriteSection(
        { actor: me.id, proposal: id },
        { intake: proposal.intake, materials, sections: sectionText(sections), section: key, instruction: ask }
      )
      await again(() => rpc("save_run", { p_actor: me.id, p_id: id, p_run: run, p_sections: text, p_instruction: ask }))
      return "written"
    })
  })
}

export async function saveSection(id: string, section: string, base: number, content: string): Promise<Result> {
  return attempt(async () => {
    const me = await actionUser("write_proposals")
    const text = cleanText(content)
    if (text.length > 12_000) throw new AppError("A section can be up to 12,000 characters.")
    if (text.length < 10 || !/\p{L}/u.test(text)) throw new AppError("This section is too short to send to a client. Write at least one sentence.")
    await rpc("edit_section", { p_actor: me.id, p_id: id, p_section: sectionKey.parse(section), p_base: base, p_content: text })
    refresh()
  })
}

export async function restoreSection(id: string, section: string, base: number, version: number): Promise<Result> {
  return attempt(async () => {
    const me = await actionUser("write_proposals")
    await rpc("restore_section", { p_actor: me.id, p_id: id, p_section: sectionKey.parse(section), p_base: base, p_version: version })
    refresh()
  })
}

// ---------- approval ----------

/** `flow` is the version of the approval stages that the salesperson was shown. */
export async function submitForApproval(id: string, revision: number, checked: number, flow: number): Promise<Result> {
  return attempt(async () => {
    const me = await actionUser("write_proposals")
    const [proposal, materials, sections] = await Promise.all([getProposal(id), getMaterials(id), getSections(id)])
    // A value saved before a rule existed is caught here.
    for (const f of FIELDS) {
      const wrong = refuse(f.key, proposal.intake[f.key] ?? "")
      if (wrong) throw new AppError(`${f.label}: ${wrong} Correct it in Inputs first.`)
    }
    const toCheck = pointsToCheck(proposal, sections, checkSections(proposal.intake, materials, sections, proposal.inputs_hash, proposal.old_names), await addressesInNotes(proposal, materials), materials).length
    if (toCheck !== checked) throw new AppError("The list of things to check has changed. Reload the page and look at it again.")
    await guarded(proposal, me.id, "Approval", "The proposal could not be sent for approval. Nothing was changed. Try again.", () =>
      rpc("submit_proposal", { p_actor: me.id, p_id: id, p_revision: revision, p_warnings: toCheck, p_flow: z.number().int().parse(flow) }))
    notifyLater(id)
    refresh()
  })
}

export async function withdrawProposal(id: string): Promise<Result> {
  return attempt(async () => {
    const me = await actionUser("write_proposals")
    await rpc("withdraw_proposal", { p_actor: me.id, p_id: id })
    refresh()
  })
}

/** What the page showed when the person decided, so a decision on something older is refused. */
const seenSchema = z.object({ revision: z.number().int(), round: z.number().int(), stage: z.number().int() })

/** Decides one stage. `done` is true after the last one. `problem` says why the PDF could not be made then. */
export async function decideProposal(id: string, seen: z.infer<typeof seenSchema>, decision: "approved" | "changes_requested", comment: string, saveClient = false): Promise<Result<{ done: boolean; stuck: boolean; problem: string | null }>> {
  return attempt(async () => {
    const me = await actionUser("approve_proposals")
    const kind = z.enum(["approved", "changes_requested"]).parse(decision)
    if (kind === "changes_requested" && !/\p{L}/u.test(comment)) throw new AppError("Say what needs to change, in a few words.")
    const { revision, round, stage } = seenSchema.parse(seen)
    const delivery = await guarded(await getProposal(id), me.id, "Approval", "Your decision could not be saved. The page shows where the proposal stands now. If it is still in review, try again.", async () => {
      if (await rpc<boolean>("take_drill", { p_step: "approval" })) throw new Error("failure drill")
      return rpc<string | null>("decide_proposal", {
        p_actor: me.id, p_id: id, p_revision: revision, p_decision: kind, p_comment: cleanText(comment).slice(0, 2000), p_save_client: saveClient === true, p_round: round, p_stage: stage,
      })
    })
    notifyLater(id)
    // Only the last stage gives a delivery. Making the PDF earlier would replace the one a client already has.
    const problem = delivery ? await makePdf(id, me.id) : null
    // The next stage can turn out to have nobody left. The app has told the salesperson and the admins.
    const stuck = kind === "approved" && !delivery && !(await rpc<{ can: string[] }>("approval_state", { p_id: id })).can.length
    refresh()
    return { done: delivery !== null, stuck, problem }
  })
}

const flowSchema = z.array(z.object({ name: z.string().max(200), from: z.number().nullable(), also: z.partialRecord(z.enum(CURRENCIES.map((c) => c.code)), z.number()).optional(), people: z.array(z.string().uuid()).max(200).nullable() })).min(1, "The flow needs at least one stage.").max(MAX_STAGES, `The flow can have up to ${MAX_STAGES} stages.`)

/** Saves the stages for every proposal that is sent from now on. The database checks names, amounts and people, and that it can work. */
export async function saveApprovalFlow(stages: Stage[], version: number): Promise<Result> {
  return attempt(async () => {
    const me = await actionUser("set_approval_flow")
    const parsed = flowSchema.safeParse(stages)
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message)
    await rpc("set_approval_flow", { p_actor: me.id, p_version: z.number().int().parse(version), p_stages: parsed.data.map((s) => ({ ...s, name: cleanText(s.name).replace(/\s+/g, " ") })) })
    refresh()
  })
}

// ---------- the team ----------

const personSchema = z.object({
  name: z.string().transform((s) => cleanText(s).replace(/\s+/g, " ")).pipe(z.string().min(1, "Enter their name.").max(80, "The name can be up to 80 characters."))
    .superRefine((v, ctx) => { const why = refuse("salesperson_name", v); if (why) ctx.addIssue(why) }),
  email: z.string().refine((e) => e.trim(), { message: "Enter their email address.", abort: true }).pipe(intakeSchema.shape.client_email).transform((e) => e.toLowerCase()),
  role: z.string().min(1, "Choose a role."),
})
const personId = z.string().uuid(), roleKey = z.string().nullable()

/** Makes an account without a password and emails the person a link to choose one. `sent` is false if only the email failed. */
export async function addPerson(input: unknown): Promise<Result<{ sent: boolean }>> {
  return attempt(async () => {
    const me = await actionUser("manage_team")
    const parsed = personSchema.safeParse(input)
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message)
    const { name, email, role } = parsed.data
    // An account without a role is taken up again: someone who left, or one that was made here before this stopped halfway.
    let id = await rpc<string | null>("begin_invite", { p_actor: me.id, p_email: email, p_role: role })
    if (!id) {
      const { data, error } = await adminClient().auth.admin.createUser({ email, user_metadata: { full_name: name } })
      if (error?.code === "email_exists") throw new AppError("Someone else added this address just now. Reload the page.")
      if (error && error.status && error.status < 500 && error.status !== 429) throw new AppError("This email address was not accepted. Check it for typing mistakes.")
      if (error || !data.user) throw new Error(`Making the account failed: ${error?.message}`)
      id = data.user.id
    }
    const token = newToken()
    await rpc("save_invite", { p_actor: me.id, p_person: id, p_name: name, p_role: role, p_token_hash: hashOf(token) })
    const roleName = (await getRoles()).find((r) => r.key === role)?.name ?? role
    const sent = await mailLink({ person: id, actor: me, token, email, name, role: roleName, invited: true })
    refresh()
    return { sent }
  })
}

/** Sends a new link. The one before it stops working. */
export async function sendNewLink(id: string, was: string | null): Promise<Result> {
  return attempt(async () => {
    const me = await actionUser("manage_team"), person = personId.parse(id), token = newToken()
    const to = await rpc<{ email: string; name: string; role: string; invited: boolean }>("renew_link", { p_actor: me.id, p_person: person, p_was: roleKey.parse(was), p_token_hash: hashOf(token) })
    const sent = await mailLink({ person, actor: me, token, ...to })
    refresh()
    if (!sent) throw new AppError("The email did not go out. Try again in a minute. The reason is in Activity.")
  })
}

/** Changes what someone may do, or takes their access away (`role` null). `short` says that too few people are left to approve. */
export async function changeRole(id: string, was: string | null, role: string | null): Promise<Result<{ short: boolean }>> {
  return attempt(async () => {
    const me = await actionUser("manage_team"), person = personId.parse(id)
    const { tell, drop, short } = await rpc<{ tell: string[]; drop: boolean; short: boolean }>("set_role", { p_actor: me.id, p_person: person, p_was: roleKey.parse(was), p_role: roleKey.parse(role) })
    // They never joined, so nothing refers to the account. If it stays, it has no access, and adding the address again takes it up.
    if (drop) await adminClient().auth.admin.deleteUser(person).then(({ error }) => { if (error) logError("team.delete_account", error) })
    tell.forEach(notifyLater)
    refresh()
    return { short }
  })
}

async function makePdf(id: string, actor: string): Promise<string | null> {
  const [proposal, delivery, approvals] = await Promise.all([getProposal(id), getDelivery(id), getApprovals(id)])
  const approval = approvals.find((a) => a.id === delivery?.approval_id)
  if (!delivery || !approval) throw new AppError("There is no approved version to make a PDF from.")
  if (delivery.outcome === "unknown") throw new AppError("An email with this PDF may already be on its way. Finish that send first.")
  return createPdf(proposal, approval, delivery, actor)
}

export async function retryPdf(id: string): Promise<Result> {
  return attempt(async () => {
    const me = await actionUser()
    const problem = await makePdf(id, me.id)
    refresh()
    if (problem) throw new AppError(problem)
  })
}

export async function reopenProposal(id: string): Promise<Result> {
  return attempt(async () => {
    const me = await actionUser("write_proposals")
    await rpc("reopen_proposal", { p_actor: me.id, p_id: id })
    refresh()
  })
}

// ---------- delivery ----------

export async function sendToClient(id: string, delivery: string, seen: string): Promise<Result> {
  return attempt(async () => {
    const me = await actionUser("write_proposals")
    try {
      await sendProposal(me.id, id, delivery, seen)
    } finally {
      refresh()
    }
  })
}

/** Asks Resend what happened to a sent email. Anyone who can open the proposal may ask. */
export async function checkDelivery(id: string, delivery: string): Promise<DeliveryCheck> {
  await actionUser()
  const found = (await getDeliveries(id)).find((d) => d.id === delivery)
  if (!found?.resend_id) return "failed"
  if (found.outcome !== "sent" || found.delivered_at) return "settled"
  return askResend(found.resend_id)
}

/** For an unclear send that is too old to retry: what the person found when they looked in Resend. */
export async function settleSend(id: string, delivery: string, wentOut: boolean): Promise<Result> {
  return attempt(async () => {
    const me = await actionUser("write_proposals")
    await rpc("settle_send", { p_actor: me.id, p_id: id, p_delivery: delivery, p_went_out: wentOut })
    refresh()
  })
}

export async function setClientLink(delivery: string, enabled: boolean): Promise<Result> {
  return attempt(async () => {
    const me = await actionUser()
    await rpc("set_link", { p_actor: me.id, p_delivery: delivery, p_enabled: enabled })
    refresh()
  })
}

// ---------- clients ----------

const clientSchema = intakeSchema.pick({ client_name: true, company_name: true, client_email: true })

export async function addClient(input: unknown): Promise<Result> {
  return attempt(async () => {
    const me = await actionUser("manage_clients")
    const parsed = clientSchema.safeParse(input)
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message)
    await rpc("add_client", { p_actor: me.id, p_name: parsed.data.client_name, p_company: parsed.data.company_name, p_email: parsed.data.client_email })
    refresh()
  })
}

export async function removeClient(id: string): Promise<Result> {
  return attempt(async () => {
    const me = await actionUser("manage_clients")
    await rpc("remove_client", { p_actor: me.id, p_id: id })
    refresh()
  })
}

// ---------- notifications ----------

export async function readNotifications(ids: number[]): Promise<Result> {
  return attempt(async () => {
    const me = await actionUser()
    await rpc("read_notifications", { p_actor: me.id, p_ids: z.array(z.number().int()).max(50).parse(ids) })
  })
}

export async function setNotifyByEmail(on: boolean): Promise<Result> {
  return attempt(async () => {
    const me = await actionUser()
    await rpc("set_notify_by_email", { p_actor: me.id, p_on: on === true })
  })
}

// ---------- failure drills ----------

export async function setDrill(step: string, on: boolean): Promise<Result> {
  return attempt(async () => {
    const me = await actionUser("run_drills")
    await rpc("set_drill", { p_actor: me.id, p_step: z.enum(["ai", "approval", "pdf", "email", "logging"]).parse(step), p_on: on })
    refresh()
  })
}
