import { createRoot } from "react-dom/client";
import { MarkdownBody } from "../features/conversation/MarkdownBody";
import { assert, until } from "./control-harness";

const fence = (info: string, body: string) => `\`\`\`${info}\n${body}\n\`\`\``;
const bars = { type: "bar", title: "Tests by day", x: { values: ["Mon", "Tue", "Wed"] }, series: [{ name: "Passed", values: [4, 6, null] }, { name: "Failed", values: [1, 0, 2] }] };

/** Charts and mockups in a reply: drawn, readable without a mouse, and closed off from Capsule. */
export async function runVisualReplyRegressions(host: HTMLElement) {
  const container = document.createElement("div");
  container.style.width = "560px";
  host.replaceChildren(container);
  const root = createRoot(container);
  const show = (text: string) => root.render(<div className="msg-body"><MarkdownBody content={text} /></div>);
  const press = (key: string) => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    container.querySelector(".md-chart-plot")!.dispatchEvent(event);
    return event.defaultPrevented;
  };
  try {
    // While it is being written, and when it is wrong, the reader sees what the agent wrote.
    show(`\`\`\`chart\n${JSON.stringify(bars)}`);
    await until(() => container.querySelector(".msg-code"));
    assert(!container.querySelector(".md-chart"), "An unfinished chart was drawn");
    show(fence("chart", JSON.stringify({ ...bars, series: [{ name: "Passed", values: [1] }] })));
    await until(() => container.querySelector(".md-media-note"));
    assert(container.querySelector(".md-media-note")!.textContent!.includes("Passed has 1 value for 3 on the x axis."), "A chart that is wrong does not say why");
    assert(container.querySelector(".msg-code")!.textContent!.includes("Tests by day"), "A chart that is wrong lost its source");

    show(fence("chart", JSON.stringify(bars)));
    await until(() => container.querySelectorAll(".md-chart-bar").length === 5);
    const plot = container.querySelector<HTMLElement>(".md-chart-plot")!;
    assert(plot.scrollWidth <= plot.clientWidth, "A chart is wider than the reply");
    const series = Array.from(container.querySelectorAll(".md-chart-bar"), (bar) => bar.getAttribute("data-series"));
    assert(series.join() === "good,bad,good,bad,bad", `What failed must not look like what passed: ${series.join()}`);
    const box = plot.getBoundingClientRect();
    plot.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: box.left + box.width / 2, clientY: box.top + 60 }));
    await until(() => container.querySelector(".md-chart-tip"));
    assert(container.querySelector(".md-chart-tip")!.textContent === "Tue6Passed0Failed", `Pointing at a bar read ${container.querySelector(".md-chart-tip")!.textContent}`);

    // The keyboard reads the same values, aloud, and leaves the page's own scrolling alone.
    assert(!press("ArrowDown"), "An upright chart took the key that scrolls the conversation");
    assert(press("End"), "End did not move to the last value");
    await until(() => container.querySelector('[aria-live="polite"]')!.textContent === "Wed: Passed no value, Failed 2");
    press("Escape");
    await until(() => !container.querySelector(".md-chart-tip"));

    container.querySelector<HTMLButtonElement>(".md-chart .md-media-button")!.click();
    await until(() => container.querySelector(".md-chart-table"));
    assert(container.querySelectorAll(".md-chart-table tbody tr").length === 3, "The table left out a row");

    const chosen: string[] = [];
    const options = "# Local file (recommended)\nNo account.\n+ Nothing to set up\n# Sync service\n- Needs a server";
    const offer = (text: string) => root.render(<div className="msg-body"><MarkdownBody content={text} onChoose={(name) => chosen.push(name)} /></div>);
    offer(`\`\`\`options\n${options.slice(0, 60)}`);
    await until(() => container.querySelectorAll(".md-option").length === 1);
    assert(!container.querySelector(".md-option button"), "An option could be chosen before the agent finished offering them");
    offer(fence("options", options));
    await until(() => container.querySelectorAll(".md-option button").length === 2);
    const [first, second] = Array.from(container.querySelectorAll(".md-option"), (option) => option.getBoundingClientRect()) as [DOMRect, DOMRect];
    assert(first.top === second.top && first.height === second.height, "Options are not side by side");
    container.querySelector<HTMLButtonElement>('[aria-label="Choose Sync service"]')!.click();
    assert(chosen.join() === "Sync service", `Choosing an option answered ${chosen.join()}`);
    show(fence("options", options));
    await until(() => container.querySelector(".md-option") && !container.querySelector(".md-option button"));
    show(fence("options", "verbose = true"));
    await until(() => container.querySelector(".msg-code")?.textContent?.includes("verbose = true"));

    show(fence('html preview height=9999 title="Sign in"', '<a href="https://example.test">Out</a><script>parent.postMessage("ran", "*")</script>'));
    await until(() => container.querySelector(".md-mockup-frame"));
    const frame = container.querySelector<HTMLIFrameElement>(".md-mockup-frame")!;
    assert(frame.getAttribute("sandbox") === "", "A mockup in a reply may run scripts");
    assert(frame.srcdoc.includes("default-src 'none'"), "A mockup in a reply has a network");
    assert(frame.style.height === "640px", "A mockup is as tall as it likes");
    assert(frame.getAttribute("aria-label") === "Sign in", "A mockup's frame has no name");
    show(fence("html", "<p>Plain</p>"));
    await until(() => container.querySelector(".msg-code"));
    assert(!container.querySelector("iframe"), "Ordinary HTML was drawn without being asked for");
  } finally {
    root.unmount();
    host.replaceChildren();
  }
}
