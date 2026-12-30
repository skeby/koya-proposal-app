import { AppError } from "@/lib/errors"

/**
 * Tries again when the connection to the database drops, and gives up at once on a refusal, which would be the
 * same the second time. Only for work that is safe to repeat: save_run stores the same answer once.
 */
export async function again<T>(work: () => Promise<T>, waits = [400, 1500]): Promise<T> {
  for (const wait of waits) {
    try {
      return await work()
    } catch (error) {
      if (error instanceof AppError) throw error
      console.error("[again]", error instanceof Error ? error.message : error)
      await new Promise((done) => setTimeout(done, wait))
    }
  }
  return work()
}
