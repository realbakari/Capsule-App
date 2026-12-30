import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { DictationHelper } from "./dictation-helper";

const voices: DictationHelper[] = [];
const NAMES = Promise.resolve(["app.ts"]);
function fixture(script: string) {
  const calls: Array<{ file: string; args: string[]; child: ChildProcessWithoutNullStreams }> = [];
  const voice = new DictationHelper(process.execPath, "darwin", (file, args) => {
    const child = spawn(process.execPath, ["-e", script], { stdio: "pipe", env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } });
    calls.push({ file, args, child });
    return child;
  });
  voices.push(voice);
  return { voice, calls };
}
afterEach(() => { for (const voice of voices.splice(0)) voice.stopAll(); });

describe("dictation process boundary", () => {
  it("checks availability without requesting microphone access", async () => {
    const { voice, calls } = fixture('console.log(JSON.stringify({type:"capability",available:true}))');
    expect(await voice.status()).toEqual({ available: true });
    expect(calls[0]?.args).toEqual(["--check"]);
  });
  it("reports unsupported platforms without starting any process", async () => {
    const voice = new DictationHelper("missing", "win32", () => { throw new Error("must not launch"); });
    expect(await voice.status()).toEqual({ available: false, detail: "Dictation runs on macOS." });
  });
  it("cancels capture, discards late text, and can start again", async () => {
    const { voice, calls } = fixture('process.on("SIGTERM", () => { console.log(JSON.stringify({type:"result",text:"late"})); process.exit(0); }); console.log(JSON.stringify({type:"listening"})); setInterval(()=>{},1000);');
    const cancelOnListening = () => voice.dictate(NAMES, event => { if (event.phase === "listening") voice.cancel(); });
    expect(await cancelOnListening()).toEqual({ kind: "cancelled" });
    expect(calls[0]?.child.exitCode).toBe(0);
    expect(await cancelOnListening()).toEqual({ kind: "cancelled" });
  });
  it("rejects malformed helper output", async () => {
    const { voice } = fixture('console.log("not json")');
    expect(await voice.dictate(NAMES, () => {})).toEqual({ kind: "error", message: "Invalid voice helper response." });
  });
  it("stops reading an availability check that says too much", async () => {
    const { voice } = fixture('console.log("a".repeat(4097))');
    expect(await voice.status()).toEqual({ available: false, detail: "Could not check on-device speech recognition." });
  });
  it("reports a helper that exits without a result", async () => {
    const { voice } = fixture('process.exit(0)');
    expect(await voice.dictate(NAMES, () => {})).toEqual({ kind: "error", message: "Dictation stopped unexpectedly." });
  });
  it("streams dictation partials and returns the final text on finish", async () => {
    const { voice, calls } = fixture(`
      const say = value => console.log(JSON.stringify(value));
      say({type:"listening",limitMs:120000}); say({type:"level",value:4}); say({type:"partial",text:"hello"}); say({type:"partial",text:"Hello there"});
      process.stdin.on("data", (line) => { if (!String(line).includes("finish")) return; say({type:"result",text:"Hello there."}); process.exit(0); });`);
    const events: unknown[] = [];
    const outcome = await voice.dictate(NAMES, event => { events.push(event); if (event.phase === "partial" && event.text === "Hello there") voice.finish(); });
    expect(calls[0]?.args).toEqual(["--dictate"]);
    expect(events).toEqual([{ phase: "listening", limitMs: 120000 }, { phase: "level", value: 1 }, { phase: "partial", text: "hello" }, { phase: "partial", text: "Hello there" }]);
    expect(outcome).toEqual({ kind: "text", text: "Hello there." });
  });
  it("sends the names before anything else, and none when they cannot be read", async () => {
    for (const [names, line] of [[() => NAMES, '["app.ts"]'], [async () => { throw new Error("no folder"); }, "[]"]] as const) {
      const { voice } = fixture('process.stdin.once("data", (line) => { console.log(JSON.stringify({type:"result",text:String(line).split("\\n")[0]})); process.exit(0); })');
      expect(await voice.dictate(names(), () => {})).toEqual({ kind: "text", text: line });
    }
  });
  it("accepts long dictation", async () => {
    const long = "word ".repeat(1000).trim();
    const { voice } = fixture(`for (let i = 1; i <= 40; i++) console.log(JSON.stringify({type:"partial",text:${JSON.stringify(long)}.slice(0, i * 120)})); console.log(JSON.stringify({type:"result",text:${JSON.stringify(long)}}))`);
    expect(await voice.dictate(NAMES, () => {})).toEqual({ kind: "text", text: long });
  });
  it("rejects a dictation line that never ends, and text past the cap", async () => {
    expect(await fixture('process.stdout.write("a".repeat(40000)); setInterval(()=>{},1000);').voice.dictate(NAMES, () => {})).toEqual({ kind: "error", message: "Invalid voice helper response." });
    expect(await fixture('console.log(JSON.stringify({type:"result",text:"a".repeat(8001)}))').voice.dictate(NAMES, () => {})).toEqual({ kind: "error", message: "Invalid voice helper response." });
  });
  it("reports a permission failure with the settings pane that fixes it", async () => {
    const { voice } = fixture('console.log(JSON.stringify({type:"error",message:"Allow Microphone access.",settings:"microphone"}))');
    expect(await voice.dictate(NAMES, () => {})).toEqual({ kind: "error", message: "Allow Microphone access.", settings: "microphone" });
  });
  it("explains a helper macOS aborted before it could ask, without offering a setting that cannot fix it", async () => {
    const { voice } = fixture('process.kill(process.pid, "SIGABRT")');
    const outcome = await voice.dictate(NAMES, () => {});
    expect(outcome).toMatchObject({ kind: "error", message: expect.stringContaining("installed Capsule app") });
    expect(outcome).not.toHaveProperty("settings");
  });
  it("ignores a settings pane it does not know", async () => {
    const { voice } = fixture('console.log(JSON.stringify({type:"error",message:"No.",settings:"../../etc"}))');
    expect(await voice.dictate(NAMES, () => {})).toEqual({ kind: "error", message: "No." });
  });
  it("keeps one capture at a time", async () => {
    const { voice } = fixture('console.log(JSON.stringify({type:"listening",limitMs:120000})); setInterval(()=>{},1000);');
    const dictation = voice.dictate(NAMES, () => {});
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(await voice.dictate(NAMES, () => {})).toEqual({ kind: "error", message: "Dictation is already running." });
    voice.cancel();
    expect(await dictation).toEqual({ kind: "cancelled" });
  });
  it("explains dictation elsewhere without starting a process", async () => {
    const voice = new DictationHelper("missing", "linux", () => { throw new Error("must not launch"); });
    expect(await voice.dictate(NAMES, () => {})).toEqual({ kind: "error", message: "Dictation runs on macOS." });
  });
  it("checks availability while dictating, and dictates while checking", async () => {
    const calls: string[] = [];
    const voice = new DictationHelper(process.execPath, "darwin", (_file, args) => {
      calls.push(args[0]!);
      const script = args[0] === "--check"
        ? 'setTimeout(() => console.log(JSON.stringify({type:"capability",available:true})), 200)'
        : 'console.log(JSON.stringify({type:"listening",limitMs:120000})); process.stdin.on("data", (line) => { if (!String(line).includes("finish")) return; console.log(JSON.stringify({type:"result",text:"Hi."})); process.exit(0); });';
      return spawn(process.execPath, ["-e", script], { stdio: "pipe", env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } });
    });
    voices.push(voice);
    const checks = [voice.status(), voice.status()];
    const dictation = voice.dictate(NAMES, () => {});
    const during = voice.status();
    const available = { available: true };
    expect(await Promise.all([...checks, during])).toEqual([available, available, available]);
    expect(calls).toEqual(["--check", "--dictate"]);
    voice.finish();
    expect(await dictation).toEqual({ kind: "text", text: "Hi." });
  });
  it("does not report a stopped check as missing recognition", async () => {
    const { voice } = fixture('setInterval(()=>{},1000);');
    const status = voice.status();
    voice.stopAll();
    expect((await status).detail).toBe("Could not check on-device speech recognition.");
  });
});
