/** Gives up waiting after a while. The work itself may still finish, so a send that ran out of time is "unknown", not failed. */
export function within<T>(ms: number, what: string, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error(`${what} took longer than ${ms / 1000} seconds`)), ms) })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}
