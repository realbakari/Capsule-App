/*
 * What happens in each scene, beat by beat. Loaded with the player, when a
 * scene comes near the view.
 */
import type { Act } from "../stage/act";
import type { BoardState } from "./BoardScene";
import type { CompareState } from "./CompareScene";
import { PHONE_STEPS, type PhoneState } from "./PhoneScene";
import { BLOCK, NOTE, type ReviewState } from "./ReviewScene";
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
  await act.set({ files: true });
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
  await act.wait(1800);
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
  act.beat("work");
  await act.wait(1400);
  await act.set({ finished: 1 });
  await act.wait(1300);
  await act.set({ finished: 2 });
  act.beat("choose");
  await act.wait(2000);
  act.place({ at: "keep", x: -0.4, y: 3 });
  await act.wait(200);
  await act.click({ at: "keep", x: 0.8, y: 0.8 });
  await act.set({ choice: "applying" });
  await act.wait(900);
  act.rest();
  act.beat("keep");
  await act.set({ choice: "kept" });
  await act.wait(1800);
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
