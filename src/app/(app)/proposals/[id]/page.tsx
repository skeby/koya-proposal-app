import type { Metadata } from "next"
import Link from "next/link"
import { OctagonXIcon, WandSparklesIcon } from "lucide-react"
import { GenerateButton, ProposalActions } from "@/components/proposal/actions"
import { Decision } from "@/components/proposal/decision"
import { Editor } from "@/components/proposal/editor"
import { Paper } from "@/components/proposal/paper"
import { ReviewPanel } from "@/components/proposal/review-panel"
import { ProposalShell } from "@/components/proposal/shell"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { pageUser } from "@/lib/auth"
import { addressesInNotes, approversFor, contentOf, getApprovals, getClients, getMaterials, getProposal, getSections, getVersions, knownProposals, listProposals, people } from "@/lib/data"
import { otherAddresses, sameClient, savedClient } from "@/lib/clients"
import { onProposal } from "@/lib/permissions"
import { buildDocument, missingFields } from "@/lib/proposal/document"
import { FIELD_LABEL, NEEDED_TO_WRITE, isBlank } from "@/lib/proposal/fields"
import { checkSections, currentCheck, pointsToCheck } from "@/lib/proposal/review"
import { anyOf, runIsLive, runProblem } from "@/lib/proposal/status"

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  return { title: (await getProposal((await params).id)).company_name }
}

export default async function ProposalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [me, proposal] = await Promise.all([pageUser(), getProposal(id)])
  const [sections, materials, versions, approvals, names] = await Promise.all([getSections(id), getMaterials(id), getVersions(id), getApprovals(id), people()])
  const { mine, decides } = onProposal(me, proposal)
  const written = Object.keys(sections).length === 6
  const live = runIsLive(proposal)
  const problem = runProblem(proposal)
  const checks = checkSections(proposal.intake, materials, sections, proposal.inputs_hash, proposal.old_names)
  const last = approvals[0]
  const deciding = decides && proposal.status === "in_review"
  const base = `/proposals/${id}`

  const shell = (children: React.ReactNode, actions?: React.ReactNode) => (
    <ProposalShell proposal={proposal} tab="proposal"
      actions={<ProposalActions proposal={proposal} mine={mine} decides={decides} written={written} page="proposal">{actions ?? <></>}</ProposalActions>}>
      {mine && problem && (
        <Alert variant="destructive" className="mb-6"><OctagonXIcon /><AlertTitle>The last run failed</AlertTitle>
          <AlertDescription><p>{problem}</p>{!written && <div className="mt-2"><GenerateButton proposal={proposal} label="Try again" variant="outline" /></div>}</AlertDescription></Alert>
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
          <p className="text-muted-foreground text-sm">The AI would have to make things up. Answer what you can, or ask the client:</p>
          <ul className="list-disc space-y-2 rounded-lg border py-4 pr-4 pl-8 text-sm">{check.questions.map((q, i) => <li key={i}>{q.question}</li>)}</ul>
          <div className="flex flex-wrap gap-2"><Button asChild size="sm"><Link href={`${base}/inputs`}>Add the answers</Link></Button><GenerateButton proposal={proposal} anyway label="Write it anyway" variant="outline" /></div>
        </section>
      )
    }
    return shell(
      <Empty className="border">
        <EmptyHeader><EmptyMedia variant="icon"><WandSparklesIcon /></EmptyMedia><EmptyTitle>No draft yet</EmptyTitle>
          <EmptyDescription>{!mine ? "The salesperson has not generated this proposal yet."
            : needed.length ? `Add ${needed.map((f) => FIELD_LABEL[f].toLowerCase()).join(", ")} first.` : "The AI writes six sections from your inputs. You can edit every one of them."}</EmptyDescription></EmptyHeader>
        {mine && <EmptyContent>{needed.length ? <Button asChild size="sm"><Link href={`${base}/inputs`}>Go to Inputs</Link></Button> : <GenerateButton proposal={proposal} />}</EmptyContent>}
      </Empty>
    )
  }

  if (mine && proposal.status === "draft") {
    // The page reaches the browser with everything passed to the editor, so it gets the names it shows and no others.
    const clients = await getClients(), others = savedClient(clients, proposal) ? [] : otherAddresses(clients, proposal)
    const writers = new Set([...Object.values(sections), ...versions].map((v) => v.author_id))
    return shell(
      <Editor key={proposal.id} proposal={proposal} sections={sections} versions={versions} materials={materials} addresses={await addressesInNotes(proposal, materials)} me={me.id}
        names={Object.fromEntries(Object.values(names).filter((p) => writers.has(p.id)).map((p) => [p.id, p.full_name]))} approvers={await approversFor(proposal.owner_id)} others={others}
        feedback={last?.decision === "changes_requested" ? { name: names[last.decided_by]?.full_name ?? "The approver", comment: last.comment ?? "", at: last.decided_at } : null} />
    )
  }

  const content = contentOf(proposal, sections)
  const doc = buildDocument(content)
  if (deciding) {
    const points = pointsToCheck(proposal, sections, checks, await addressesInNotes(proposal, materials)), clients = await getClients(), saved = Boolean(savedClient(clients, proposal)), others = otherAddresses(clients, proposal)
    const owners = Object.fromEntries((await listProposals()).map((p) => [p.id, names[p.owner_id]?.full_name ?? "someone else"]))
    const same = sameClient(await knownProposals(id), proposal).map((k) => ({ id: k.id, company: k.company, status: k.status, owner: owners[k.id] }))
    return shell(
      <div className="grid items-start gap-6 text-sm lg:gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="min-w-0 overflow-hidden rounded-lg border"><Paper doc={doc} /></div>
        <ReviewPanel proposal={proposal} materials={materials} points={points} saved={saved} others={others} same={same}
          asked={last?.decision === "changes_requested" ? { name: last.decided_by === me.id ? "You" : names[last.decided_by]?.full_name ?? "An approver", comment: last.comment ?? "", at: last.decided_at } : null} />
      </div>,
      // A new key for each version: a tick for one address must not carry over to another.
      <Decision key={proposal.revision} proposal={proposal} warnings={points.length} isNew={!saved} others={others} />
    )
  }

  const approver = last?.decision === "approved" ? names[last.decided_by]?.full_name : null
  const approvers = proposal.status === "in_review" ? anyOf(await approversFor(proposal.owner_id)) : ""
  return shell(
    <div className="mx-auto max-w-3xl">
      <p className="text-muted-foreground mb-4 text-sm">
        {proposal.status === "in_review" ? (approvers ? `Waiting for ${approvers}. The text is locked until they decide.` : "Nobody else can approve proposals at the moment. Ask whoever runs the app. The text is locked until someone decides.")
          : proposal.status === "draft" ? "The salesperson is still working on this."
          : `Approved by ${approver ?? "an approver"}. This is the version the client gets.`}
        {proposal.status === "draft" && missingFields(proposal.intake).length > 0 && " Some details are still to confirm."}
      </p>
      <div className="overflow-hidden rounded-lg border"><Paper doc={doc} /></div>
    </div>
  )
}
