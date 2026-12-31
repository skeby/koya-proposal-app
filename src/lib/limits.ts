/** Limits that more than one place needs. The database holds the last word on all but the file size: see check_ai_limits and add_material. */
export const MAX_FILE_BYTES = 4 * 1024 * 1024
export const MAX_NOTES_CHARS = 60_000
export const DAY_LIMIT = { calls: 200, dollars: 5 }

/** The shortest password someone can choose. */
export const MIN_PASSWORD = 10
