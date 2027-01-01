import type { Metadata } from "next"
import Link from "next/link"
import { OctagonXIcon, WandSparklesIcon } from "lucide-react"
import { ByHandButton, GenerateButton, ProposalActions } from "@/components/proposal/actions"
import { Decision } from "@/components/proposal/decision"
import { Editor } from "@/components/proposal/editor"
import { Paper } from "@/components/proposal/paper"
import { ReviewPanel } from "@/components/proposal/review-panel"
import { StageList, type ShownStage } from "@/components/proposal/stage-list"
import { ProposalShell } from "@/components/proposal/shell"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { pageUser } from "@/lib/auth"
import { addressesInNotes, approvalPlan, approvalState, clientCheck, contentOf, getApprovalFlow, getApprovals, getMaterials, getProposal, getSections, getStarts, getVersions, namesOf } from "@/lib/data"
import { isPerPart } from "@/lib/approval"
import { can, onProposal } from "@/lib/permissions"
import { buildDocument, missingFields } from "@/lib/proposal/document"
import { FIELD_LABEL, NEEDED_TO_WRITE, isBlank } from "@/lib/proposal/fields"
import { tidyPrice } from "@/lib/proposal/price"
import { approvedIn, checkSections, currentCheck, inWords, neverGenerated, pointsToCheck } from "@/lib/proposal/review"
import { anyOf, runIsLive, runProblem } from "@/lib/proposal/status"

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  return { title: (await getProposal((await params).id)).company_name }
}

export default async function ProposalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [me, proposal] = await Promise.all([pageUser(), getProposal(id)])
  const [sections, materials, versions, approvals, state, starts] = await Promise.all([getSections(id), getMaterials(id), getVersions(id), getApprovals(id), approvalState(id), getStarts(id)])
  // Only the people this page can show.
  const writers = [...Object.values(sections), ...versions].map((v) => v.author_id)
  const names = await namesOf([...writers, ...approvals.map((a) => a.decided_by), ...(state?.can ?? []), ...(state?.asked ?? [])])
  const { mine } = onProposal(me, proposal), nameOf = (who: string) => names[who] ?? "someone who left"
  const written = Object.keys(sections).length === 6
  const live = runIsLive(proposal)
  const problem = runProblem(proposal)
  const checks = checkSections(proposal.intake, materials, sections, proposal.inputs_hash, proposal.old_names)
  const last = approvals[0]
  // Whoever may decide the stage it is in, also if the app asked someone else.
  const deciding = Boolean(state?.mine)
  const stages = proposal.stages ?? [], round = approvals.filter((a) => a.round === proposal.round && a.decision === "approved")
  const waits = state ? (state.asked.length ? anyOf(state.asked.map(nameOf)) : anyOf(state.can.map(nameOf), state.total)) : ""
  const shownStages: ShownStage[] = stages.length < 2 ? [] : stages.map((s, i) => {
    const done = round.find((a) => a.stage === i + 1)
    return done ? { name: s.name, state: "done", who: nameOf(done.decided_by), at: done.decided_at } : { name: s.name, state: i + 1 === proposal.stage ? "now" : "next", who: state?.asked.includes(me.id) ? "you" : waits }
  })
  const base = `/proposals/${id}`

  const shell = (children: React.ReactNode, actions?: React.ReactNode) => (
    <ProposalShell proposal={proposal} tab="proposal"
      actions={<ProposalActions proposal={proposal} mine={mine} decides={deciding} written={written} byHand={neverGenerated(starts)} page="proposal">{actions ?? <></>}</ProposalActions>}>
      {mine && problem && (
        <Alert variant="destructive" className="mb-6"><OctagonXIcon /><AlertTitle>The last run failed</AlertTitle>
          <AlertDescription><p>{problem}</p>{!written && <div className="mt-2 flex flex-wrap gap-2"><GenerateButton proposal={proposal} label="Try again" variant="outline" /><ByHandButton id={id} /></div>}</AlertDescription></Alert>
      )}
      {children}
    </ProposalShell>
  )

  if (live && !written) {
    return shell(
      <div className="mx-auto grid max-w-2xl gap-4 py-8" role="status">
        <p className="font-medium">Writing the proposal</p>
        <p className="text-muted-foreground text-sm">Your notes are checked first, then all six sections are written. You can leave this page; the draft will be here when you come back.</p>
        <Skeleton className="mt-4 h-8 w-2/3" />{[1, 2, 3, 4].map((n) => <Skeleton key={n} className="h-20" />)}
      </div>
    )
  }

  if (!written) {
    const check = currentCheck(proposal)
    const needed = NEEDED_TO_WRITE.filter((f) => isBlank(proposal.intake[f]))
    if (mine && check && !check.enough_detail) {
      return shell(
        <section className="mx-auto grid max-w-2xl gap-4 py-6">
          <h2 className="text-lg font-semibold">These notes are too thin to write from</h2>
          <p className="text-muted-foreground text-sm">The rest would have to be made up. Answer what you can, or ask the client:</p>
          <ul className="list-disc space-y-2 rounded-lg border py-4 pr-4 pl-8 text-sm">{check.questions.map((q, i) => <li key={i}>{q.question}</li>)}</ul>
          <div className="flex flex-wrap gap-2"><Button asChild size="sm"><Link href={`${base}/inputs`}>Add the answers</Link></Button><GenerateButton proposal={proposal} anyway label="Write it anyway" variant="outline" /><ByHandButton id={id} /></div>
        </section>
      )
    }
    return shell(
      <Empty className="border">
        <EmptyHeader><EmptyMedia variant="icon"><WandSparklesIcon /></EmptyMedia><EmptyTitle>No draft yet</EmptyTitle>
          <EmptyDescription>{!mine ? "The salesperson has not generated this proposal yet."
            : needed.length ? `Add ${needed.map((f) => FIELD_LABEL[f].toLowerCase()).join(", ")} first.` : "Your inputs become six sections. You can edit every one of them. If you write it yourself, they start with what you typed in the form."}</EmptyDescription></EmptyHeader>
        {mine && (needed.length > 0 || !problem) && <EmptyContent>{needed.length ? <Button asChild size="sm"><Link href={`${base}/inputs`}>Go to Inputs</Link></Button> : <div className="flex flex-wrap justify-center gap-2"><GenerateButton proposal={proposal} /><ByHandButton id={id} /></div>}</EmptyContent>}
      </Empty>
    )
  }

  if (mine && proposal.status === "draft") {
    // The page reaches the browser with everything passed to the editor, so it gets the names it shows and no others.
    const { others } = await clientCheck(proposal.client_email, proposal.company_name)
    const [plan, flow] = await Promise.all([approvalPlan(id), getApprovalFlow()]), who = await namesOf(plan.stages.flatMap((s) => s.people))
    return shell(
      <Editor key={proposal.id} proposal={proposal} sections={sections} versions={versions} materials={materials} addresses={await addressesInNotes(proposal, materials)} me={me.id}
        names={Object.fromEntries(writers.map((w) => [w, names[w]]))} others={others}
        plan={{ version: plan.version, enough: plan.enough, stages: plan.stages.map(({ name, from, also, people, total }) => ({ name, from, also, who: anyOf(people.map((p) => who[p] ?? "someone who left"), total) })), recurring: flow.stages.some((s) => s.from !== null) && isPerPart(proposal.intake.estimated_pricing) }}
        feedback={last?.decision === "changes_requested" ? { name: names[last.decided_by] ?? "The approver", comment: last.comment ?? "", at: last.decided_at } : null} />
    )
  }

  const content = contentOf(proposal, sections)
  const doc = buildDocument(content)
  if (deciding) {
    const points = pointsToCheck(proposal, sections, checks, await addressesInNotes(proposal, materials), materials), { saved, others, same, known } = await clientCheck(proposal.client_email, proposal.company_name, id)
    // What was decided before this round: what an approver asked for then, and the price they saw.
    const before = approvals.find((a) => a.round !== proposal.round), price = before?.content.intake.estimated_pricing ?? ""
    const next = stages[proposal.stage ?? stages.length]
    return shell(
      <div className="grid items-start gap-6 text-sm lg:gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="min-w-0 overflow-hidden rounded-lg border"><Paper doc={doc} /></div>
        <ReviewPanel proposal={proposal} materials={materials} points={points} saved={saved} others={others} same={same} known={known}
          stages={shownStages} asks={state?.asked.length && !state.asked.includes(me.id) ? waits : null} last={!next} oldPrice={price && tidyPrice(price) !== tidyPrice(proposal.intake.estimated_pricing) ? price : null}
          recurring={isPerPart(proposal.intake.estimated_pricing) && (await getApprovalFlow()).stages.some((s) => s.from !== null)}
          asked={before?.decision === "changes_requested" ? { name: before.decided_by === me.id ? "You" : nameOf(before.decided_by), comment: before.comment ?? "", at: before.decided_at } : null} />
      </div>,
      // A new key for each version and stage: a tick for one address must not carry over to another. The last approver confirms the address.
      <Decision key={`${proposal.revision} ${proposal.round} ${proposal.stage}`} proposal={proposal} warnings={points.length} isNew={!saved && !next} others={others} next={next ? `${proposal.stage! + 1}. ${next.name}` : null} />
    )
  }

  const approver = last?.decision === "approved" ? inWords(approvedIn(approvals, last).map((a) => nameOf(a.decided_by))) : null
  // Someone who can approve, but not this stage, should know why there are no buttons.
  const stage = stages[(proposal.stage ?? 1) - 1], own = round.find((a) => a.decided_by === me.id)
  const why = mine || !state || !can(me, "approve_proposals") ? "" : own ? `You approved ${own.stage}. ${own.stage_name}. ` : proposal.owner_id === me.id ? "You cannot approve your own proposal. "
    : !stage?.people || stage.people.includes(me.id) ? "You are needed for a later stage, so someone else decides this one. " : ""
  return shell(
    <div className="mx-auto max-w-3xl">
      <p className="text-muted-foreground mb-4 text-sm">
        {why}
        {proposal.status === "in_review" ? (waits ? (stages.length > 1 ? "The text is locked until the last stage is decided." : `Waiting for ${waits}. The text is locked until they decide.`)
          : `Nobody can decide on this at the moment, because everyone who could has left or may no longer approve. ${can(me, "set_approval_flow") ? "Choose someone else on the Approval flow page. " : mine ? "Ask whoever runs the app to choose someone else. " : ""}${mine ? "Then withdraw it and send it again." : can(me, "set_approval_flow") ? "Then the salesperson withdraws it and sends it again." : "The salesperson has been told."}`)
          : proposal.status === "draft" ? "The salesperson is still working on this."
          : `Approved by ${approver ?? "an approver"}. This is the version the client gets.`}
        {proposal.status === "draft" && missingFields(proposal.intake).length > 0 && " Some details are still to confirm."}
      </p>
      {state && shownStages.length > 0 && <div className="mb-6 rounded-lg border p-4"><StageList stages={shownStages} /></div>}
      <div className="overflow-hidden rounded-lg border"><Paper doc={doc} /></div>
    </div>
  )
}
