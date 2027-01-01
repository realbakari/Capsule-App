#!/usr/bin/env node
/*
 * Adds today's download totals to <folder>/downloads.csv, and draws them for its
 * README. Takes GitHub's releases on standard input, as `gh api --paginate
 * --slurp` prints them. Run each day by .github/workflows/downloads.yml.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const HEADER = "date,mac,windows,mac_updates";
const folder = process.argv[2];
const files = JSON.parse(readFileSync(0, "utf8")).flat().flatMap((release) => release.assets);
const total = (ending) => files.filter((file) => file.name.endsWith(ending)).reduce((sum, file) => sum + file.download_count, 0);

const today = new Date().toISOString().slice(0, 10);
const record = path.join(folder, "downloads.csv");
const earlier = existsSync(record) ? readFileSync(record, "utf8").trim().split("\n").slice(1).filter((row) => !row.startsWith(today)) : [];
const rows = [...earlier, [today, total(".dmg"), total(".exe"), total(".zip")].join(",")];
writeFileSync(record, `${[HEADER, ...rows].join("\n")}\n`);

const last = rows.at(-1).split(",");
writeFileSync(path.join(folder, "chart.svg"), chart(rows.map((row) => row.split(","))));
writeFileSync(path.join(folder, "README.md"), `# Capsule downloads

On ${last[0]}, all versions together: **${last[1]}** Mac installers, **${last[2]}** Windows installers, **${last[3]}** Mac updates.

![Installers downloaded so far, for Mac and for Windows](chart.svg)

These are GitHub's own counts of files fetched, not of people. The Windows number includes updates, which fetch the installer again. Every day is in [downloads.csv](downloads.csv).
`);

// The website's host builds every branch that does not say otherwise, and looks for this in the site's own folder.
mkdirSync(path.join(folder, "apps/desktop"), { recursive: true });
writeFileSync(path.join(folder, "apps/desktop/vercel.json"), '{ "git": { "deploymentEnabled": false } }\n');

/** Both totals over time, from zero, each named at the end of its line. */
function chart(days) {
  const left = 52, right = 660, top = 24, bottom = 280;
  const time = ([date]) => Date.parse(date);
  const start = time(days[0]), span = time(days.at(-1)) - start || 1;
  const most = Math.max(4, ...days.flatMap(([, mac, windows]) => [Number(mac), Number(windows)]));
  const step = [1, 2, 5, 10].map((size) => size * 10 ** Math.floor(Math.log10(most / 4))).find((size) => size * 4 >= most);
  const x = (day) => left + (time(day) - start) / span * (right - left);
  const y = (value) => bottom - value / (step * 4) * (bottom - top);
  const ends = [["mac", "Mac", 1], ["windows", "Windows", 2]].map(([name, label, column]) => ({ name, label, column, value: days.at(-1)[column], at: y(days.at(-1)[column]) }));
  // Two totals that are close would print their names over each other.
  const [upper, lower] = ends.toSorted((a, b) => a.at - b.at);
  const apart = Math.max(0, 18 - (lower.at - upper.at)) / 2;
  upper.text = upper.at - apart; lower.text = lower.at + apart;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 320" font-family="system-ui, sans-serif" font-size="13">
<style>
  .ground { fill: #fff } text { fill: #57534e } .name { fill: #1c1917; font-weight: 600 } .grid { stroke: #e7e5e4 }
  polyline { stroke-width: 2; stroke-linejoin: round; stroke-linecap: round }
  .mac { stroke: #2a78d6; fill: #2a78d6 } .windows { stroke: #c2570c; fill: #c2570c }
  @media (prefers-color-scheme: dark) { .ground { fill: #0d1117 } text { fill: #a8a29e } .name { fill: #f5f5f4 } .grid { stroke: #292c33 } .mac { stroke: #3987e5; fill: #3987e5 } .windows { stroke: #d9692b; fill: #d9692b } }
</style>
<rect class="ground" width="800" height="320" rx="8"/>
${[0, 1, 2, 3, 4].map((line) => `<line class="grid" x1="${left}" x2="${right}" y1="${y(line * step)}" y2="${y(line * step)}"/><text x="${left - 10}" y="${y(line * step) + 4}" text-anchor="end">${line * step}</text>`).join("\n")}
<text x="${left}" y="304">${days[0][0]}</text>${days.length > 1 ? `<text x="${right}" y="304" text-anchor="end">${days.at(-1)[0]}</text>` : ""}
${ends.map(({ name, label, column, value, at, text }) => `<polyline class="${name}" style="fill: none" points="${days.map((day) => `${x(day).toFixed(1)},${y(day[column]).toFixed(1)}`).join(" ")}"/><circle class="${name}" cx="${x(days.at(-1))}" cy="${at}" r="4"/><text class="name" x="${x(days.at(-1)) + 12}" y="${text + 4}">${label} ${value}</text>`).join("\n")}
</svg>
`;
}
