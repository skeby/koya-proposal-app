import type { Me, Proposal } from "@/lib/types"

/** Everything a role can allow. The database has the same list, and the roles table says which role has what. */
export const PERMISSIONS = [
  { key: "write_proposals", label: "Write and send their own proposals" },
  { key: "see_all_proposals", label: "See everyone's proposals and activity" },
  { key: "approve_proposals", label: "Approve other people's proposals" },
  { key: "manage_clients", label: "Add and remove clients" },
  { key: "delete_proposals", label: "Delete other people's proposals that were never sent" },
  { key: "see_team", label: "See the team, and what each role can do" },
  { key: "manage_team", label: "Add people, change roles and take access away" },
  { key: "set_approval_flow", label: "Set the stages that approval goes through" },
  { key: "run_drills", label: "Run failure drills" },
] as const

export type Permission = (typeof PERMISSIONS)[number]["key"]

/** Use this to decide what to show. The database asks the same question again before it changes anything. */
export const can = (me: Pick<Me, "permissions">, permission: Permission) => me.permissions.includes(permission)

/** What this person is to one proposal. Never both: nobody decides on their own. */
export const onProposal = (me: Me, p: Pick<Proposal, "owner_id">) => ({
  mine: p.owner_id === me.id && can(me, "write_proposals"),
  decides: p.owner_id !== me.id && can(me, "approve_proposals"),
})
