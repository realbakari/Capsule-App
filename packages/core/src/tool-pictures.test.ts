import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { ToolPictures } from "./tool-pictures.js";
import { agentDirectory, engineIn, useScriptedAgent } from "./test-fixture.js";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

it("keeps pictures by what their bytes are, and only for the conversation they belong to", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "capsule-pictures-"));
  const store = new ToolPictures(directory, () => {});
  const kept = store.keep("one", [{ data: PNG }, { data: PNG }, { data: Buffer.from("<svg/>").toString("base64") }, {}, { path: "relative.png" }, { path: path.join(directory, "missing.png") }]);
  expect(kept).toEqual({ pictures: [{ id: expect.stringMatching(/^[a-f0-9]{64}\.png$/u), width: 1, height: 1 }], missed: 4 });
  const { id } = kept.pictures[0]!;
  expect(readFileSync(store.file("one", id)!).toString("base64")).toBe(PNG);
  for (const wrong of ["../one/" + id, id + "/..", "x.png"]) expect(store.file("one", wrong)).toBeUndefined();
  expect(store.file("../one", id)).toBeUndefined();
  store.keep("two", [{ data: PNG }]);
  store.sweep((session) => session === "one");
  expect(readdirSync(directory)).toEqual(["one"]);
  store.remove("one", [id]);
  expect(existsSync(store.file("one", id)!)).toBe(false);
});

it("shows a picture Codex made with its answer, one it looked at in the step, and forgets both with the conversation", async () => {
  const directory = agentDirectory("capsule-pictures-flow-");
  const picture = path.join(directory, "made.png");
  writeFileSync(picture, Buffer.from(PNG, "base64"));
  vi.stubEnv("CAPSULE_CODEX_TEST_PICTURE", picture);
  useScriptedAgent("codex", "pictures");
  const engine = engineIn(directory, { autoConnect: true });
  await engine.start();
  const project = engine.createProject({ name: "Pictures", workingDirectory: directory });
  const { session } = await engine.spawnHarness({ projectId: project.id, harnessId: "codex" });
  const { run } = await engine.sendMessage({ sessionId: session.id, content: "Draw a square", agentId: "codex", mode: "chat" });
  await vi.waitFor(() => expect(engine.getRun(run.id)?.status).toBe("completed"));
  const steps = engine.listRunEvents(run.id).filter((event) => event.type === "tool").map((event) => event.data as { toolCallId: string; title: string; status: string; details?: { input?: string; output?: string; pictures?: Array<{ id: string }>; missedPictures?: number } });
  const step = (id: string) => steps.find((item) => item.toolCallId === id)!;
  expect(step("made")).toMatchObject({ title: "Generate image", status: "completed", details: { input: "A small red square", pictures: [{ width: 1, height: 1 }] } });
  expect(step("refused")).toMatchObject({ status: "failed", details: { output: "The plan's limit for making images is reached." } });
  expect(step("seen")).toMatchObject({ title: "Read", details: { locations: [picture], pictures: [{ width: 1 }] } });
  expect(step("shot")).toMatchObject({ details: { missedPictures: 1 } });
  expect(JSON.stringify(steps)).not.toContain("bm90IGEg");
  const [made] = engine.getRun(run.id)!.pictures!;
  expect(made).toEqual(step("made").details!.pictures![0]);
  const file = engine.toolPictureFile(run.id, made!.id)!;
  // Storage counts this folder, so it has to be the one the picture is in.
  expect(path.dirname(path.dirname(file))).toBe(engine.toolPicturesFolder);
  expect(readFileSync(file).toString("base64")).toBe(PNG);
  await engine.deleteSession(session.id);
  expect(existsSync(file)).toBe(false);
  await engine.stop();
});
