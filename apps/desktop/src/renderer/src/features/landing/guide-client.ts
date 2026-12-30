// Search, copy and the contents list. Loaded only on a page of the documentation.
interface Entry { name: string; text: string; href: string; label: string; content: string }

const find = <T extends HTMLElement>(selector: string, inside: ParentNode = document) => inside.querySelector<T>(selector)!;
const all = <T extends HTMLElement>(selector: string) => Array.from(document.querySelectorAll<T>(selector));

const dialog = find<HTMLDialogElement>(".guide-dialog");
const field = find<HTMLInputElement>("input", dialog);
const results = find("nav", dialog);
const status = find("[role=status]", dialog);
const trigger = find<HTMLButtonElement>(".guide-search");
let entries: Entry[] | undefined;

function search() {
  if (!entries) return;
  const query = field.value.trim().toLowerCase();
  const words = query.split(/\s+/u);
  const matches = query ? entries.filter((entry) => words.every((word) => entry.content.includes(word))).sort((a, b) => Number(b.label.includes(query)) - Number(a.label.includes(query)))
    : entries.filter((entry) => !entry.href.includes("#")).slice(0, 6);
  status.textContent = !query ? "Suggested guides" : matches.length ? `${matches.length} matching ${matches.length === 1 ? "section" : "sections"}` : "No matches. Try a different term.";
  results.scrollTop = 0;
  results.replaceChildren(...matches.map((entry) => {
    const link = document.createElement("a");
    const snippet = document.createElement("small");
    const start = Math.max(0, entry.text.toLowerCase().indexOf(words[0]!) - 38);
    link.href = entry.href;
    link.textContent = entry.name;
    link.onclick = () => dialog.close();
    snippet.textContent = (start ? "…" : "") + entry.text.slice(start, start + 140);
    link.append(snippet);
    return link;
  }));
}

async function openSearch() {
  dialog.showModal();
  field.focus();
  field.select();
  if (!entries) {
    status.textContent = "Loading guides…";
    try {
      const response = await fetch("/docs/search.json");
      if (!response.ok) throw new Error(String(response.status));
      entries = (await response.json() as Entry[]).map((entry) => ({ ...entry, label: entry.name.toLowerCase(), content: `${entry.name} ${entry.text}`.toLowerCase() }));
    } catch {
      status.textContent = "Couldn’t load search. Browse the guides or close and retry.";
      return;
    }
  }
  search();
}

trigger.hidden = false;
if (!/Mac|iPhone|iPad/u.test(navigator.userAgent)) find("kbd", trigger).textContent = "Ctrl K";
trigger.onclick = openSearch;
find("button", dialog).onclick = () => dialog.close();
field.oninput = search;
document.addEventListener("keydown", (event) => {
  if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
  event.preventDefault();
  if (!dialog.open) void openSearch();
});
dialog.addEventListener("keydown", (event) => {
  const first = results.firstElementChild as HTMLElement | null;
  if (event.key === "Enter" && event.target === field) first?.click();
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  event.preventDefault();
  const item = (event.target as HTMLElement).closest("a");
  const next = event.key === "ArrowDown" ? item?.nextElementSibling ?? first : item?.previousElementSibling ?? field;
  (next as HTMLElement | null)?.focus();
});

function enableCopy(button: HTMLButtonElement, contents: () => string) {
  const label = button.textContent;
  let timer: number | undefined;
  button.hidden = false;
  button.onclick = async () => {
    window.clearTimeout(timer);
    button.textContent = await navigator.clipboard.writeText(contents()).then(() => "Copied", () => "Select text to copy");
    timer = window.setTimeout(() => { button.textContent = label; }, 2200);
  };
}
all("header > .guide-copy").forEach((button) => enableCopy(button as HTMLButtonElement, () => {
  const body = find(".guide-prose").cloneNode(true) as HTMLElement;
  body.querySelectorAll("button").forEach((item) => item.remove());
  return `${find(".guide h1").innerText}\n\n${body.textContent!.trim()}`;
}));
all(".guide-prose pre code").forEach((code) => {
  const button = Object.assign(document.createElement("button"), { className: "guide-copy", type: "button", textContent: "Copy" });
  code.parentElement!.prepend(button);
  enableCopy(button, () => code.textContent!.trimEnd());
});

const tree = find(".guide-tree");
tree.scrollTop = find('[aria-current="page"]', tree).offsetTop - tree.clientHeight / 2;

const sections = all<HTMLAnchorElement>(".guide-toc a").map((link) => ({ link, heading: document.getElementById(link.hash.slice(1))! }));
function highlight() {
  const current = sections.findLast(({ heading }) => heading.getBoundingClientRect().top < 130) ?? sections[0];
  for (const section of sections) {
    if (section === current) section.link.setAttribute("aria-current", "location"); else section.link.removeAttribute("aria-current");
  }
}
addEventListener("scroll", highlight, { passive: true });
highlight();
export {};
