import { isBlank, type SectionKey } from "./fields"
import type { Intake } from "@/lib/types"

/** What was typed, line by line. A "#" would turn a line into a heading. */
const lines = (text: string) => text.split("\n").map((l) => l.trim().replace(/^#{1,6}\s+/, "")).filter(Boolean)
const asTyped = (text: string) => lines(text).join("\n\n")
const asList = (text: string) => lines(text).map((l) => `- ${l.replace(/^(?:[-*•]|\d+[.)])\s+/, "")}`).join("\n")

/**
 * The six sections, filled in from the form without the AI, for someone who writes the proposal by hand.
 * The sentences around the form's words are from Koya's own template. What is missing in the form is left out here:
 * the proposal marks it, and it cannot go for approval before it is filled in.
 */
export function sectionsFromForm(f: Intake): Record<SectionKey, string> {
  const or = (text: string, filled: string, missing: string) => (isBlank(text) ? missing : filled)
  return {
    introduction: [
      "Thank you for taking the time to speak with us. Based on our conversation, we have put together this proposal to help with the following:",
      asTyped(f.client_needs_summary),
      ...(isBlank(f.goals_and_objectives) ? [] : ["What this should achieve:", asTyped(f.goals_and_objectives)]),
    ].join("\n\n"),
    proposed_solution: or(f.project_scope, `### Project scope\n${asTyped(f.project_scope)}`, "We will agree the scope with you before we start."),
    deliverables: or(f.recommended_services, `You can expect the following:\n\n${asList(f.recommended_services)}`, "We will agree the deliverables with you before we start."),
    timeline: or(f.proposed_timeline, "This includes the work itself, testing and changes after your feedback.", "We will agree the dates with you before we start."),
    pricing: `${or(f.estimated_pricing, "", "We will confirm the price with you. ")}If your needs change during the project, we will work with you to adjust the scope and pricing.`,
    next_steps: "If you are happy with this proposal, we will send over an agreement to formalise the engagement and start the project. You can reach us with any questions.\n\nWe look forward to working with you.",
  }
}
