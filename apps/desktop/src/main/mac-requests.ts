import { record, type AttentionSummary, type Project } from "@capsule/shared";

/*
 * What macOS asks of Capsule through the native add-on (native/Mac.swift): text
 * or files sent from another app, and the actions in Shortcuts, Spotlight and
 * Siri. None of them answers a request from an agent: that needs a person who
 * can read all of it.
 */

export interface MacHost {
  /** Resolves once Capsule can answer. */
  ready(): Promise<void>;
  projects(): Pick<Project, "id" | "name">[];
  waiting(): AttentionSummary;
  start(projectId: string, content: string): Promise<{ agent: string; project: string }>;
  send(given: { text: string; files: string[] }): Promise<void>;
}

export interface MacReply { projects?: Array<{ id: string; name: string }>; titles?: string[]; said?: string; error?: string }

export async function answerMac(value: unknown, host: MacHost): Promise<MacReply> {
  const { kind, text, projectId, files } = record(value);
  await host.ready();
  if (kind === "send") {
    await host.send({ text: typeof text === "string" ? text : "", files: Array.isArray(files) ? files.filter((file) => typeof file === "string") : [] });
    return {};
  }
  if (kind === "projects") return { projects: host.projects().map(({ id, name }) => ({ id, name })) };
  if (kind === "waiting") {
    const summary = host.waiting();
    const titles = summary.items.filter((item) => item.state === "needs-input" || item.state === "blocked").map((item) => item.title);
    return { titles, said: titles.length ? `${titles.length} ${titles.length === 1 ? "conversation needs" : "conversations need"} you: ${titles.join(", ")}.` : "Nothing needs you." };
  }
  if (kind === "start" && typeof projectId === "string" && typeof text === "string" && text.trim()) {
    const { agent, project } = await host.start(projectId, text);
    return { said: `${agent} started in ${project}.` };
  }
  throw new Error("Capsule does not know that request.");
}

interface MacAddon { start(handler: (json: string) => void): void; answer(id: number, json: string): void; projectsChanged(): void }

/** Loads the add-on. Undefined where there is none, and Capsule does without. */
export function loadMacAddon(file: string, host: MacHost): MacAddon | undefined {
  const native = { exports: {} as MacAddon };
  try {
    process.dlopen(native, file);
    native.exports.start((json) => {
      const request: unknown = JSON.parse(json);
      const { id } = record(request);
      void answerMac(request, host).catch((error: unknown): MacReply => ({ error: error instanceof Error ? error.message : "Capsule could not do that." }))
        .then((reply) => { if (typeof id === "number") native.exports.answer(id, JSON.stringify(reply)); });
    });
    return native.exports;
  } catch (error) {
    console.warn("The Mac add-on is unavailable:", error);
    return undefined;
  }
}
