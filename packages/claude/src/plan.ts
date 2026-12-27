import { readPlanEntries, type RunTask } from "@capsule/shared";

const MAX_TASKS = 256;
interface Entry { content: string; status: string }
const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

/**
 * Claude's plan, kept from the calls that change it one task at a time.
 * `TodoWrite` sent the whole list with every change. The task tools send only
 * the change, and a new task's number comes back with its result.
 */
export class ClaudePlan {
  private readonly tasks = new Map<string, Entry>();
  private readonly calls = new Map<string, { name: string; input: Record<string, unknown> }>();

  /** Notes a call that will change the plan once it has worked. */
  call(id: string, name: string, input: unknown): void {
    if (name !== "TaskCreate" && name !== "TaskUpdate" && name !== "TaskList") return;
    if (this.calls.size < MAX_TASKS) this.calls.set(id, { name, input: object(input) });
  }

  /** The whole plan when this result changed it. `value` is the structured result, absent when one message answers several calls. */
  result(id: string, failed: boolean, text: string | undefined, value: unknown): RunTask[] | undefined {
    const call = this.calls.get(id);
    this.calls.delete(id);
    if (!call || failed) return undefined;
    const { input } = call; const result = object(value);
    if (call.name === "TaskList") {
      if (!Array.isArray(result.tasks)) return undefined;
      this.tasks.clear();
      for (const task of result.tasks.map(object)) this.set(task.id, task.subject, task.status);
    } else if (call.name === "TaskCreate") {
      const created = object(result.task).id ?? /^Task #(\S+) created/u.exec(text ?? "")?.[1];
      // A finished plan is over, and this is the first task of the next one.
      if ([...this.tasks.values()].every(({ status }) => status === "completed")) this.tasks.clear();
      this.set(created, input.subject, "pending");
    } else {
      const known = typeof input.taskId === "string" ? this.tasks.get(input.taskId) : undefined;
      if (!known || result.success === false) return undefined;
      if (input.status === "deleted") this.tasks.delete(input.taskId as string);
      else this.set(input.taskId, input.subject ?? known.content, input.status ?? known.status);
    }
    return readPlanEntries([...this.tasks].map(([task, entry]) => ({ id: task, ...entry })));
  }

  clear(): void { this.tasks.clear(); this.calls.clear(); }

  private set(id: unknown, content: unknown, status: unknown): void {
    if (typeof id !== "string" || !id || typeof content !== "string" || (!this.tasks.has(id) && this.tasks.size >= MAX_TASKS)) return;
    this.tasks.set(id, { content, status: typeof status === "string" ? status : "pending" });
  }
}
