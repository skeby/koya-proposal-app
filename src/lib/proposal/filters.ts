/** The filters above the list of proposals. The database knows what each key means (`list_proposals`). */
export const FILTERS = [
  { key: "all", label: "All" }, { key: "draft", label: "Drafts" }, { key: "in_review", label: "In review" },
  { key: "ready", label: "Approved" }, { key: "sent", label: "Sent" }, { key: "failed", label: "Failed" },
] as const
export type Show = (typeof FILTERS)[number]["key"]

export const listPath = (show: Show, page = 1) => {
  const query = new URLSearchParams({ ...(show !== "all" && { show }), ...(page > 1 && { page: String(page) }) }).toString()
  return query ? `/proposals?${query}` : "/proposals"
}
