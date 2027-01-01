import { createRoot } from "react-dom/client";
import type { ApprovalRequest } from "@capsule/shared";
import { ApprovalCards } from "../features/conversation/ApprovalCards";
import { assert, button, fill, pause, press, settle, until, workspace } from "./control-harness";

const request = (id: string, target: string, second: number, questions?: unknown): ApprovalRequest => ({
  id, runId: "run", sessionId: "thread", agentId: "agent", agentName: "Agent", action: "run a command", target, reason: "", status: "pending",
  createdAt: `2026-10-12T00:00:0${second}Z`, ...(questions ? { details: { questions } } : {}),
} as unknown as ApprovalRequest);

/** Every waiting request in the conversation, in arrival order, and an answer only ever reaches the request it was meant for. */
export async function runApprovalRegressions(host: HTMLElement) {
  const container = document.createElement("div");
  host.append(container);
  const root = createRoot(container);
  const resolved: string[] = [];
  const answered: Array<[string, unknown]> = [];
  let extra: unknown;
  let reach: Promise<unknown> = Promise.resolve(undefined);
  const listed = (requests: ApprovalRequest[]) => {
    window.testWorkspace = workspace({ approvals: requests }, {
      approvalReach: () => reach,
      resolveApproval: async (id: string, decision: string) => { resolved.push(`${id}:${decision}`); },
      answerAgentQuestion: async (id: string, answers: unknown, extras?: unknown) => { answered.push([id, answers]); extra = extras; },
      pickFiles: async () => ["/shots/notes.txt"], saveImageAttachment: async () => "/shots/Pasted image.png", saveClipboardImage: async () => { throw new Error("The clipboard was read for a picture that came with the event"); }, getPathForFile: () => "",
      validateAttachments: async (files: Array<{ name: string; path: string }>) => {
        if (files.some((file) => file.name === "gone.txt")) throw new Error("gone.txt was moved or deleted. Attach it again.");
        return files.map((file) => ({ ...file, size: 3, ...(file.name.endsWith(".png") ? { mimeType: "image/png", thumbnail: "data:image/png;base64,AAAA" } : {}) }));
      },
    });
  };
  const show = async (requests: ApprovalRequest[], key = "thread", readOnly = false) => {
    listed(requests);
    root.render(<ApprovalCards key={key} requests={requests} readOnly={readOnly} />);
    await settle();
  };
  const cards = () => container.querySelectorAll<HTMLElement>('[aria-label="Approval required"]');
  const questionCards = () => Array.from(container.querySelectorAll<HTMLElement>(".question-card"));
  const targets = () => Array.from(container.querySelectorAll(".conversation-approval-target"), (node) => node.textContent).join();
  const target = () => container.querySelector(".conversation-approval-target")?.textContent;
  const moreButton = () => container.querySelector<HTMLButtonElement>('[aria-label="More options"]');
  const item = (label: string) => Array.from(document.querySelectorAll<HTMLButtonElement>('.action-menu [role="menuitem"]')).find((node) => node.textContent?.startsWith(label));
  try {
    const [first, second, third] = [request("a1", "pnpm test", 1), request("a2", "rm -rf build", 2), request("a3", "git push", 3)];
    await show([second, first]);
    assert(cards().length === 2 && targets() === "pnpm test,rm -rf build", "The waiting requests are not all shown, oldest first");
    await show([second, first, third]);
    assert(targets() === "pnpm test,rm -rf build,git push", "A new request did not go last");
    await show([request("a0", "late, but older", 0), second, first, third]);
    assert(targets() === "pnpm test,rm -rf build,git push,late, but older", "An older request that arrived late moved the cards already on screen");

    /* A double click on Approve once answers one request, even when the next is already in its place. */
    await pause(700);
    button(container, "Approve once")!.click();
    await until(() => resolved.length === 1, "Approve once did nothing");
    await show([second, third]);
    assert(target() === "rm -rf build", "Answering did not bring the next request");
    button(container, "Approve once")!.click();
    button(container, "Deny")!.click();
    await settle();
    assert(resolved.join() === "a1:approved_once", `A double click answered the next request: ${resolved.join()}`);
    await pause(700);
    button(container, "Approve once")!.focus();
    await press("Enter");
    await until(() => resolved.length === 2, "The next request could not be answered from the keyboard");
    await show([third]);
    await press("Enter");
    await press(" ");
    await settle();
    assert(resolved.join() === "a1:approved_once,a2:approved_once", `A key meant for the answered request reached the next: ${resolved.join()}`);
    assert(container.contains(document.activeElement), "Keyboard focus was lost when the next request appeared");

    /* The wider choices are named, and a long command cannot push the answers away. */
    const long = request("long", Array.from({ length: 300 }, (_, line) => `echo line ${line}`).join("\n"), 1);
    await show([long], "long");
    await pause(700);
    const more = moreButton();
    assert(more && more.getAttribute("aria-expanded") === "false" && more.getAttribute("aria-haspopup") === "menu", "The wider choices have no labelled control");
    const card = cards()[0]!;
    const visible = (label: string) => {
      const box = button(container, label)!.getBoundingClientRect();
      const frame = card.getBoundingClientRect();
      return box.height > 0 && box.bottom <= frame.bottom + 1 && box.top >= frame.top && frame.height <= innerHeight * .6;
    };
    assert(visible("Deny") && visible("Approve once"), "A long command pushed the answers out of the card");
    assert(container.textContent?.includes("Scroll to read all of it."), "A clipped command does not say there is more");
    more.focus(); more.click(); await settle();
    assert(visible("Deny") && visible("Approve once") && item("Deny and reply") && button(container, "Allow for this conversation"), "Opening the wider choices hid the answers");
    const reply = item("Deny and reply")!.getBoundingClientRect();
    assert(reply.top >= 0 && reply.bottom <= innerHeight, "The wider choices opened out of sight");
    assert(document.querySelector(".action-menu")!.contains(document.activeElement), "The menu did not take keyboard focus");
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); await settle();
    assert(!item("Deny and reply") && document.activeElement === moreButton(), "Escape did not return to More options");
    assert(resolved.length === 2, "Opening and closing the menu answered a request");

    /* The sentence says what will happen. Only a request to look twice at is coloured, and its Approve is never the bright button. */
    const run = (id: string, command: string) => ({ ...request(id, command, 1), details: { kind: "execute", locations: [], truncated: false, canApproveOnce: true, subject: { kind: "execute", title: command, command, paths: [] } } }) as ApprovalRequest;
    await show([run("calm", "pnpm test"), run("risky", "rm -rf build")], "risk");
    const [calm, risky] = Array.from(cards());
    assert(calm!.querySelector(".approval-heading strong")?.textContent === "Run pnpm test" && !calm!.classList.contains("risky"), "A routine request is not one plain sentence");
    assert(risky!.classList.contains("risky") && risky!.querySelector(".approval-risk")?.textContent === "Deletes files", "A deletion is not marked");
    const face = (card: HTMLElement) => getComputedStyle(card.querySelector(".approval-once")!).backgroundColor;
    assert(face(calm!) !== face(risky!), "Approving a deletion looks like approving a routine command");

    /* A command whose Git would start the folder's own program can be allowed once, and nothing wider is offered. */
    const wider = async (id: string, details: object) => {
      const asked = run(id, "git status");
      await show([{ ...asked, details: { ...asked.details!, ...details } } as ApprovalRequest], id);
      await pause(700);
      moreButton()!.click(); await settle();
      const offered = ["Deny and reply", "Allow for this conversation", "Always allow in every project"].filter((label) => item(label) || button(container, label)).join();
      document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); await settle();
      return offered;
    };
    const plain = await wider("plain-git", {}), heldGit = await wider("held-git", { runsHeldGit: true });
    assert(plain === "Deny and reply,Allow for this conversation,Always allow in every project", `An ordinary command lost its wider answers: ${plain}`);
    assert(heldGit === "Deny and reply" && button(container, "Approve once"), `Held Git offers more than once: ${heldGit}`);

    /* A count that arrives after the card moves its answers, so a click already on its way is dropped. */
    let counted!: (reach: unknown) => void;
    reach = new Promise((resolve) => { counted = resolve; });
    const wipe = { ...run("counted", "rm -rf build"), details: { ...run("counted", "rm -rf build").details!, command: "rm -rf build" } };
    await show([wipe], "reach");
    await pause(700);
    assert(!container.querySelector(".approval-reach"), "A count was shown before there was one");
    counted({ kind: "delete", files: 1204, bytes: 1_153_434, uncommitted: 3 });
    await until(() => container.querySelector(".approval-reach"), "The count never arrived");
    assert(container.querySelector(".approval-reach")?.textContent === "Deletes 1,204 files, 1.1 MB. 3 are not committed.", `The count reads wrong: ${container.querySelector(".approval-reach")?.textContent}`);
    button(container, "Approve once")!.click(); await settle();
    assert(!resolved.includes("counted:approved_once"), "A click landed as the count moved the answers");

    /* A long request is read step by step, and a change as its lines. */
    const change = { ...request("change", "", 1), details: { kind: "edit", locations: ["/app/a.ts"], truncated: false, canApproveOnce: true, preview: " same\n-old\n+new" } } as ApprovalRequest;
    await show([run("steps", "pnpm build --filter site --filter docs --filter app --mode production; ls dist && rm -rf dist"), change], "rows");
    const rows = (card: HTMLElement, kind: string) => Array.from(card.querySelectorAll(`.request-row${kind}`), (row) => row.textContent).join("|");
    const [steps, edited] = Array.from(cards());
    assert(rows(steps!, "") === "pnpm build --filter site --filter docs --filter app --mode production;|ls dist &&|rm -rf dist" && rows(steps!, "[data-risky]") === "rm -rf dist", `A command's steps are not apart: ${rows(steps!, "")}`);
    assert(rows(edited!, '[data-change="-"]') === "-old" && rows(edited!, '[data-change="+"]') === "+new", `A change is not shown as its lines: ${rows(edited!, "")}`);

    await show([long], "viewer", true);
    assert(!button(container, "Approve once") && container.textContent?.includes("can only read"), "A read-only device can answer");

    /* Questions: number then Enter keeps the pick, and leaving the conversation keeps the answers. */
    const options = ["Postgres", "SQLite", "MySQL"].map((label) => ({ label }));
    const ask = request("q1", "", 1, [
      { id: "db", question: "Which database?", options, multiSelect: false, allowOther: true, secret: false },
      { id: "parts", question: "Which parts?", options: ["API", "Site", "CLI"].map((label) => ({ label })), multiSelect: true, allowOther: false, secret: false },
      { id: "why", question: "Why?", options: [], multiSelect: false, allowOther: true, secret: false },
    ]);
    const optionAt = (at: number) => container.querySelectorAll<HTMLButtonElement>("[data-option]")[at]!;
    const digit = async (key: string) => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); await settle(); };
    await show([ask, request("q2", "", 2, [{ id: "x", question: "Next?", options, multiSelect: false, allowOther: false, secret: false }])], "ask");
    await pause(700);
    optionAt(0).focus();
    await digit("2");
    assert(optionAt(1).getAttribute("aria-checked") === "true", "A number key did not pick");
    await press("Enter");
    assert(container.textContent?.includes("Which parts?"), "Enter after a number key did not continue");
    button(container, "Back")!.click(); await settle();
    assert(optionAt(1).getAttribute("aria-checked") === "true" && optionAt(0).getAttribute("aria-checked") === "false", "Enter changed the picked answer");
    const own = container.querySelector<HTMLInputElement>(".question-other")!;
    fill(own, "Something else"); await settle();
    assert(optionAt(1).getAttribute("aria-checked") === "false", "Typing left the choice picked");
    optionAt(0).click(); await settle();
    assert(own.value === "Something else" && optionAt(0).getAttribute("aria-checked") === "true", "Picking a choice erased the typed answer");
    own.focus(); await press("Enter");
    assert(container.textContent?.includes("Which database?") && optionAt(0).getAttribute("aria-checked") === "false", "Enter in the typed answer did not choose it");
    optionAt(1).click(); await settle();
    button(container, "Next")!.click(); await settle();
    assert(container.querySelector(".question-options")?.contains(document.activeElement), "The next question did not take focus");
    await digit("1"); await digit("3");
    await press("Enter");
    const why = await until(() => container.querySelector<HTMLInputElement>(".question-other"), "Enter unpicked a choice instead of continuing");
    assert(why instanceof HTMLTextAreaElement, "A typed answer cannot hold more than one line");
    fill(why, "It is"); await settle();
    const oneLine = why.getBoundingClientRect().height;
    fill(why, "It is\nsmall\nand local"); await settle();
    assert(why.getBoundingClientRect().height > oneLine, "The answer field did not grow with its lines");
    fill(why, "It is small"); await settle();
    await show([], "elsewhere");
    await show([ask], "ask-again");
    assert(container.querySelector<HTMLInputElement>(".question-other")?.value === "It is small", "Leaving the conversation lost the answers");
    await pause(700);
    button(container, "Send answer")!.click();
    await until(() => answered.length === 1, "The answers were not sent");
    await settle();
    assert(JSON.stringify(answered[0]) === '["q1",{"db":["SQLite"],"parts":["API","CLI"],"why":["It is small"]}]', `Wrong answers: ${JSON.stringify(answered[0])}`);
    assert(button(container, "Don’t answer")!.disabled, "An answered question can be declined");
    assert(extra === undefined, "Answers without files carried something else");

    /* The numbers on a question work from an empty message box too, but never take a character out of a message. */
    const only = (id: string) => request(id, "", 4, [{ id: "db", question: "Which database?", options, multiSelect: false, allowOther: true, secret: false }]);
    const box = document.createElement("textarea");
    box.className = "composer-field";
    host.append(box);
    try {
      const type = async (key: string, on: HTMLElement = box) => {
        on.focus();
        const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
        on.dispatchEvent(event); await settle();
        return event.defaultPrevented;
      };
      const picked = () => Array.from(container.querySelectorAll("[data-option]"), (node) => node.getAttribute("aria-checked")).indexOf("true");
      await show([only("q4")], "numbers");
      assert(!await type("2") && picked() < 0, "A number typed as the question arrived answered it");
      await pause(700);
      box.value = "Port 808";
      assert(!await type("2") && picked() < 0, "A number inside a message picked an answer");
      box.value = "";
      assert(!await type("9") && picked() < 0, "A number with no choice was taken from the message box");
      assert(await type("2") && picked() === 1 && document.activeElement === optionAt(1), "A number in the empty message box did not pick its choice");
      await press("Enter");
      await until(() => answered.at(-1)?.[0] === "q4", "Enter after the number did not send the answer");
      answered.pop();
      await show([only("q5"), only("q6")], "two");
      await pause(700);
      await type("3");
      assert(questionCards().map((card) => card.querySelectorAll('[aria-checked="true"]').length).join() === "1,0", "A number picked in more than the first question");
      window.testWorkspace = { ...window.testWorkspace, api: { ...window.testWorkspace.api as object, isDesktop: false, remoteMode: "viewer" } };
      root.render(<ApprovalCards key="viewer-only" requests={[only("q7")]} readOnly />); await settle(); await pause(700);
      assert(!await type("1") && picked() < 0, "A read-only device picked an answer");
    } finally { box.remove(); }

    /* A pasted screenshot answers on its own, a picked file joins it, and a secret takes neither. */
    const shots = request("q3", "", 3, [
      { id: "look", question: "What does it look like?", options: [], multiSelect: false, allowOther: true, secret: false },
      { id: "key", question: "Which key?", options: [], multiSelect: false, allowOther: true, secret: true },
    ]);
    await show([shots], "files");
    await pause(700);
    const labelled = (label: string) => container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);
    const paste = () => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array([1])], "image.png", { type: "image/png" }));
      container.querySelector(".question-other")!.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
    };
    paste();
    await until(() => container.querySelector('.attached-files img'), "A pasted screenshot was not shown with the answer");
    const picture = container.querySelector<HTMLElement>(".attached-files .composer-attachment--image")!.getBoundingClientRect();
    const remove = labelled("Remove Pasted image.png")!.getBoundingClientRect();
    assert(remove.right <= picture.right && remove.top - picture.top < 8 && picture.right - remove.right < 8, "The remove button is not on the picture's corner");
    assert(container.querySelector(".composer-attachment-thumb")!.getBoundingClientRect().height > 40, "The attached picture is squashed");
    labelled("Attach files to this answer")!.click();
    await until(() => container.querySelector(".attached-files")?.textContent?.includes("notes.txt"), "A picked file was not shown with the answer");
    labelled("Remove notes.txt")!.click(); await settle();
    assert(!container.querySelector(".attached-files")?.textContent?.includes("notes.txt"), "A removed file stayed");
    button(container, "Next")!.click(); await settle();
    assert(container.textContent?.includes("Which key?") && !labelled("Attach files to this answer"), "A screenshot alone did not answer, or a secret answer offered files");
    paste(); await settle();
    assert(!container.querySelector(".attached-files"), "A secret answer took a pasted picture");
    fill(container.querySelector<HTMLInputElement>(".question-other")!, "abc"); await settle();
    button(container, "Send answer")!.click();
    await until(() => answered.length === 2, "The answer with a file was not sent");
    assert(JSON.stringify(extra) === '{"sessionId":"thread","files":{"look":[{"name":"Pasted image.png","path":"/shots/Pasted image.png","size":3,"mimeType":"image/png"}]}}', `Wrong files: ${JSON.stringify(extra)}`);
  } finally { root.unmount(); container.remove(); }
}
