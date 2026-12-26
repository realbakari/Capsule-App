/** Runs `task` once, shortly after the last burst began, however many times it was asked for meanwhile. */
export function coalesce(task: () => void, delay: number): { (): void; cancel(): void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const request = () => {
    timer ??= setTimeout(() => { timer = undefined; task(); }, delay);
  };
  request.cancel = () => { clearTimeout(timer); timer = undefined; };
  return request;
}
