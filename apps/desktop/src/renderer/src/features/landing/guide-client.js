// Only the static guide pages load this module.
const dialog = document.querySelector(".guide-dialog");
const field = dialog.querySelector("input");
const results = dialog.querySelector("nav");
const status = dialog.querySelector("[role=status]");
const trigger = document.querySelector(".guide-search");
const copy = document.querySelector(".guide-copy");
const site = document.querySelector(".site");
let entries;

function search() {
  if (!entries) return;
  const query = field.value.trim().toLowerCase();
  const words = query.split(/\s+/);
  const matches = entries.filter(entry => words.every(word => entry.content.includes(word)));
  results.scrollTop = 0;
  matches.sort((a,b) => Number(b.label.includes(query)) - Number(a.label.includes(query)));
  results.replaceChildren();
  status.textContent = !query ? "Suggested guides" : matches.length ? matches.length + " matching sections" : "No matches. Try a different term.";
  for (const entry of query ? matches : entries.filter(item => !item.href.includes("#")).slice(0, 6)) {
    const link = document.createElement("a");
    link.href = entry.href;
    link.textContent = entry.name;
    const snippet = document.createElement("small");
    const start = Math.max(0, entry.text.toLowerCase().indexOf(words[0]) - 38);
    snippet.textContent = (start ? "…" : "") + entry.text.slice(start, start + 140);
    link.append(snippet);
    link.onclick = () => dialog.close();
    results.append(link);
  }
}
async function openSearch() {
  dialog.showModal();
  field.focus();
  field.select();
  if (!entries) {
    status.textContent = "Loading guides…";
    try {
      const response = await fetch("/docs/search.json");
      if (!response.ok) throw new Error();
      entries = (await response.json()).map(entry => ({
        ...entry, label: entry.name.toLowerCase(), content: (entry.name + " " + entry.text).toLowerCase(),
      }));
    } catch {
      status.textContent = "Couldn’t load search. Browse the guides or close and retry.";
      return;
    }
  }
  search();
}
trigger.hidden = false;
if (!/Mac|iPhone|iPad/.test(navigator.platform)) trigger.querySelector("kbd").textContent = "Ctrl K";
trigger.onclick = openSearch;
dialog.querySelector("button").onclick = () => dialog.close();
field.oninput = search;
document.addEventListener("keydown", event => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    if (!dialog.open) openSearch();
  }
});
dialog.addEventListener("keydown", event => {
  if (event.key === "Enter" && event.target === field) results.firstElementChild?.click();
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  event.preventDefault();
  const item = event.target.closest("a");
  if (event.key === "ArrowDown") (item?.nextElementSibling || results.firstElementChild)?.focus();
  else (item?.previousElementSibling || field).focus();
});
function enableCopy(button, contents) {
  button.hidden = false;
  const label = button.textContent;
  let timer;
  button.onclick = async () => {
    clearTimeout(timer);
    try {
      await navigator.clipboard.writeText(contents());
      button.textContent = "Copied";
    } catch {
      button.textContent = "Select text to copy";
    }
    timer = setTimeout(() => { button.textContent = label; }, 2200);
  };
}
enableCopy(copy, () => {
  const body = document.querySelector(".guide-prose").cloneNode(true);
  body.querySelectorAll("button").forEach(button => button.remove());
  return document.querySelector(".guide h1").innerText + "\n\n" + body.textContent.trim();
});
for (const code of document.querySelectorAll(".guide-prose pre code")) {
  const button = document.createElement("button");
  button.className = "guide-copy";
  button.type = "button";
  button.textContent = "Copy";
  code.parentElement.prepend(button);
  enableCopy(button, () => code.textContent.trimEnd());
}
const tree = document.querySelector(".guide-tree");
const active = tree.querySelector('[aria-current="page"]');
tree.scrollTop = active.offsetTop - tree.clientHeight / 2;
const sections = Array.from(document.querySelectorAll(".guide-toc a"), link => [link, document.getElementById(link.hash.slice(1))]);
function highlight() {
  const current = sections.findLast(([, heading]) => heading.getBoundingClientRect().top < 130) ?? sections[0];
  for (const pair of sections) {
    if (pair === current) pair[0].setAttribute("aria-current", "location");
    else pair[0].removeAttribute("aria-current");
  }
}
site.addEventListener("scroll", highlight, {passive: true});
highlight();
