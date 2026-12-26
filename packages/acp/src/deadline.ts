/** What `pending` settles to, or a rejection with `error()` when it has not settled after `ms`. It is not stopped. */
export async function withDeadline<T>(pending: Promise<T>, ms: number, error: () => Error): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([pending, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(error()), ms); })]); }
  finally { clearTimeout(timer); }
}
