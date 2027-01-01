/*
 * What happens in each scene, beat by beat. Loaded with the player, when a
 * scene comes near the view.
 */
import type { Act } from "../stage/act";
import type { BoardState } from "./BoardScene";
import { ASK, type ChannelState } from "./ChannelScene";
import type { CompareState } from "./CompareScene";
import { BRANCHES, MERGE, NOTHING, type FlowState, type Leg } from "./FlowScene";
import type { TeamState } from "./TeamScene";
import { PHONE_STEPS, type PhoneState } from "./PhoneScene";
import { BLOCK, NOTE, type ReviewState } from "./ReviewScene";
import { CARRY_ON, type SwitchState } from "./SwitchScene";
import { MESSAGE, REQUEST, STEPS, type HeroState } from "./HeroScene";

export async function hero(act: Act<HeroState>) {
  act.beat("type");
  act.place({ at: "send", x: -1.5, y: -3 });
  await act.wait(600);
  await act.type("draft", REQUEST, 25);
  await act.wait(150);
  await act.click("send");
  await act.set({ sent: true, draft: "" });
  act.rest();
  await act.wait(620);

  act.beat("work");
  const times = ["4s", "21s", "48s"];
  for (const index of [0, 1, 2]) {
    await act.set({ steps: index, live: STEPS[index]!, time: times[index]! });
    await act.wait([820, 950, 850][index]!);
  }
  // The others get on with theirs meanwhile.
  await act.set({ others: 1 });

  act.beat("ask");
  await act.set({ steps: 3, live: "" });
  await act.set({ ask: "waiting" });
  await act.wait(1000);
  await act.click("approve");
  await act.set({ ask: "approving" });
  await act.wait(420);
  act.rest();
  await act.set({ ask: "answered", live: STEPS[3], time: "1m 12s" });
  await act.wait(850);

  act.beat("test");
  await act.set({ steps: 4, live: STEPS[4], time: "1m 24s" });
  await act.wait(1150);
  await act.set({ steps: 5, live: "" });
  await act.wait(260);

  act.beat("reply");
  await act.set({ settled: true });
  await act.wait(650);
  await act.set({ files: true, others: 2 });
  await act.wait(1000);

  act.beat("review");
  await act.click({ at: "branch", x: 0.96, y: 0.85 });
  await act.set({ review: true });
  await act.wait(850);
  await act.click({ at: "message", x: 0.7 });
  await act.type("message", MESSAGE, 24);
  await act.wait(180);
  await act.click("push");
  await act.set({ push: "working" });
  await act.wait(1000);
  act.beat("commit");
  await act.set({ push: "done" });
  await act.wait(700);
  await act.click("request");
  await act.set({ request: "writing" });
  await act.wait(1300);
  await act.click({ at: "open", x: 0.6 });
  await act.set({ request: "opening" });
  await act.wait(800);
  act.rest();
  await act.set({ request: "open" });
  await act.wait(1800);
}

export async function flow(act: Act<FlowState>) {
  await act.set({ drawn: true });
  await act.wait(800);
  for (const [branch, commits] of BRANCHES.entries()) {
    act.beat(`branch ${branch + 1}`);
    await act.set({ branch });
    await act.wait(200);
    const legs = [...NOTHING];
    const go = async (step: number, leg: Leg) => { legs[step] = leg; await act.set({ legs: [...legs] }); };
    const carry = async (step: number) => { await go(step, "out"); await act.wait(720); await go(step, "landed"); };
    // Each sets off while the one before is still on its way.
    await Promise.all(commits.map(async (_, step) => {
      await act.wait(step * 480);
      await go(step, "in");
      await act.wait(700);
      await carry(step);
    }));
    await act.wait(520);
    // The merge is yours, so nothing runs in from an agent.
    await carry(MERGE);
    await act.wait(2600);
    // What this branch added leaves the way it came, last first.
    for (let step = MERGE; step >= 0; step -= 1) { await go(step, "none"); await act.wait(80); }
    await act.wait(260);
  }
}

export async function channel(act: Act<ChannelState>) {
  act.beat("ask");
  act.place({ at: "send", x: -1.5, y: -3 });
  await act.wait(600);
  await act.type("draft", ASK, 22);
  await act.wait(250);
  await act.click("send");
  await act.set({ sent: true, draft: "" });
  act.rest();
  await act.wait(600);
  act.beat("work");
  await act.set({ claude: "working" });
  await act.wait(1900);
  await act.set({ claude: "done" });
  await act.wait(1000);
  act.beat("hand over");
  await act.set({ handed: true });
  await act.wait(900);
  await act.set({ codex: "working" });
  await act.wait(1900);
  await act.set({ codex: "done" });
  await act.wait(1500);
  act.beat("your call");
  await act.set({ asked: true });
  await act.wait(1800);
}

export async function team(act: Act<TeamState>) {
  act.beat("goal");
  await act.wait(400);
  await act.set({ goal: true });
  await act.wait(600);
  await act.set({ signal: "goal" });
  await act.wait(600);
  await act.set({ signal: undefined, lead: 1 });
  await act.wait(800);
  act.beat("split");
  await act.set({ signal: "split" });
  await act.wait(560);
  for (const given of [1, 2, 3]) {
    await act.set({ given });
    await act.wait(80);
  }
  await act.set({ signal: undefined, lead: 2 });
  await act.wait(800);
  act.beat("tell");
  await act.set({ told: 1 });
  await act.wait(1900);
  await act.set({ told: 2 });
  await act.wait(700);
  act.beat("ask");
  await act.set({ done: [0], signal: "asking" });
  await act.wait(600);
  await act.set({ signal: "question" });
  await act.wait(600);
  await act.set({ signal: undefined, ask: "waiting" });
  await act.wait(1800);
  act.beat("answer");
  await act.set({ ask: "answered" });
  await act.wait(650);
  await act.set({ signal: "answer", done: [0, 1] });
  await act.wait(600);
  await act.set({ signal: "answered" });
  await act.wait(1200);
  act.beat("fit");
  await act.set({ done: [0, 1, 2], signal: "report" });
  await act.wait(650);
  await act.set({ signal: undefined, lead: 3 });
  await act.wait(1200);
}

export async function switching(act: Act<SwitchState>) {
  const compact = act.layout === "compact";
  act.beat("limit");
  act.place({ at: "agent", x: -1, y: -2 });
  await act.wait(1500);
  await act.set({ stopped: true });
  await act.wait(1700);
  act.beat("pick");
  await act.click("agent");
  await act.set({ picking: true });
  await act.wait(600);
  await act.click({ at: "codex", x: 0.4 });
  await act.set({ agent: "codex" });
  await act.wait(260);
  await act.set({ picking: false });
  await act.wait(300);
  await act.type("draft", CARRY_ON, 32);
  await act.wait(150);
  await act.click("send");
  await act.set({ asked: true, draft: "" });
  act.rest();
  await act.wait(500);
  act.beat("work");
  await act.set({ live: "Read the unfinished email" });
  await act.wait(1000);
  if (compact) { await act.set({ pane: "browser" }); await act.wait(1300); }
  await act.set({ live: "Fill in the name and the order", built: 1 });
  await act.wait(900);
  await act.set({ live: "Test an order that ships in two boxes", built: 2 });
  await act.wait(420);
  await act.set({ built: 3 });
  await act.wait(420);
  await act.set({ built: 4 });
  await act.wait(900);
  act.beat("done");
  await act.set({ live: "", done: true });
  await act.wait(2000);
}

export async function board(act: Act<BoardState>) {
  act.beat("review");
  act.place({ at: "done", x: -0.6, y: 3.4 });
  await act.wait(1500);
  await act.click({ at: "done", x: 0.6 });
  act.beat("accept");
  await act.set({ accepted: true });
  act.rest();
  await act.wait(900);
  act.beat("start");
  await act.set({ started: 1 });
  await act.wait(260);
  await act.set({ started: 2 });
  await act.wait(1300);
  act.beat("work");
  await act.set({ working: 1 });
  await act.wait(500);
  await act.set({ working: 2 });
  await act.wait(1800);
}

export async function compare(act: Act<CompareState>) {
  act.beat("ask");
  // The phone design starts on the page, with the message already sent.
  const wide = act.layout === "wide";
  if (wide) act.place({ at: "send", x: -1.5, y: -3 });
  await act.wait(1700);
  if (wide) await act.click("send");
  // Asking two agents opens Compare by itself.
  await act.set({ sent: true, panel: "compare" });
  act.rest();
  act.beat("work");
  await act.wait(1100);
  await act.set({ tick: 1 });
  await act.wait(750);
  await act.set({ tick: 2, finished: 1 });
  await act.wait(750);
  await act.set({ tick: 3 });
  await act.wait(750);
  await act.set({ finished: 2 });
  await act.wait(1100);
  act.beat("compare");
  act.place({ at: "file", x: -0.4, y: 4 });
  await act.click("file");
  await act.set({ by: "file" });
  await act.wait(2600);
  await act.click("candidates");
  await act.set({ by: "candidates" });
  await act.wait(450);
  act.beat("keep");
  await act.click({ at: "keep", x: 0.8, y: 0.8 });
  await act.set({ choice: "applying" });
  await act.wait(800);
  await act.set({ choice: "kept" });
  await act.wait(1100);
  act.beat("see");
  await act.click({ at: "switcher", x: 0.1, y: 0.6 });
  await act.set({ picking: true });
  await act.wait(420);
  await act.click({ at: "browser", x: 0.5 });
  await act.set({ picking: false, panel: "browser" });
  act.rest();
  await act.wait(2200);
}

export async function review(act: Act<ReviewState>) {
  act.beat("note");
  act.place({ at: "line", x: 0.75, y: 6 });
  await act.wait(1100);
  await act.move({ at: "plus" });
  await act.set({ over: true });
  await act.wait(250);
  await act.click("plus");
  await act.set({ note: "writing" });
  await act.wait(500);
  await act.type("text", NOTE, 27);
  await act.wait(200);
  await act.click({ at: "add", x: 0.7, y: 0.75 });
  await act.set({ note: "saved", over: false });
  await act.wait(650);
  act.beat("send");
  await act.click({ at: "attach", x: 0.8, y: 0.75 });
  await act.set({ note: "sent", draft: BLOCK, pane: "thread" });
  await act.wait(1100);
  await act.click("send");
  await act.set({ asked: true, draft: "" });
  act.rest();
  await act.wait(500);
  await act.set({ working: true });
  await act.wait(1300);
  act.beat("fix");
  await act.set({ working: false, fixed: true });
  if (act.layout === "compact") {
    await act.wait(1300);
    await act.set({ pane: "review" });
  }
  await act.wait(2000);
}

export async function phone(act: Act<PhoneState>) {
  act.beat("work");
  await act.wait(1300);
  act.beat("ask");
  await act.set({ steps: 2, live: "", asking: true });
  await act.wait(2000);
  await act.click("allow");
  await act.set({ allowed: true });
  await act.wait(420);
  act.beat("allowed");
  await act.set({ asking: false, live: PHONE_STEPS[2] });
  await act.wait(1300);
  await act.set({ steps: 3, live: PHONE_STEPS[3] });
  await act.wait(2000);
}
