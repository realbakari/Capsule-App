/** ISO day in local time, so "today" means the user's today. Usage is counted and charted by this key. */
export function dayKey(at: number): string {
  const date = new Date(at);
  return `${date.getFullYear()}-${`${date.getMonth() + 1}`.padStart(2, "0")}-${`${date.getDate()}`.padStart(2, "0")}`;
}
