import type { SimulatorElement } from "@capsule/shared";

/**
 * What is on a simulator's screen, as assistive technology reads it. The touch
 * bridge reports it from the app under test, so nothing in it is trusted: each
 * field is checked here, once, and an agent is handed it as the app's words.
 */

const text = (value: unknown, limit: number) => (typeof value === "string" ? value.replace(/\s+/gu, " ").trim().slice(0, limit) : "");

export function readElements(value: unknown): SimulatorElement[] {
  if (!Array.isArray(value)) throw new Error("The simulator did not say what is on its screen.");
  return value.flatMap((item): SimulatorElement[] => {
    const row = (item ?? {}) as Record<string, unknown>;
    const [x, y, width, height] = [row.x, row.y, row.width, row.height].map((part) => (typeof part === "number" && Number.isFinite(part) ? Math.round(part) : -1)) as [number, number, number, number];
    const role = text(row.role, 40);
    if (!role || x < 0 || y < 0 || width <= 0 || height <= 0) return [];
    const label = text(row.label, 300), shown = text(row.value, 300), id = text(row.id, 200);
    return [{
      role, x, y, width, height,
      ...(label ? { label } : {}), ...(shown ? { value: shown } : {}), ...(id ? { id } : {}),
      ...(row.disabled === true ? { disabled: true } : {}), ...(row.selected === true ? { selected: true } : {}),
    }];
  });
}

const inside = (inner: SimulatorElement, outer: SimulatorElement) =>
  inner.x >= outer.x - 1 && inner.y >= outer.y - 1 && inner.x + inner.width <= outer.x + outer.width + 1 && inner.y + inner.height <= outer.y + outer.height + 1;

/**
 * One line for each element, with the point to tap. A control's own text and
 * picture are left out, since its line already says them.
 */
export function describeElements(elements: readonly SimulatorElement[]): string {
  const lines: string[] = [];
  let last: SimulatorElement | undefined;
  for (const element of elements) {
    const said = element.label ?? element.value ?? "";
    const repeats = last && !element.value && (element.role === "text" || element.role === "image") && inside(element, last) && (last.label ?? "").includes(said);
    if (repeats) continue;
    last = element;
    const notes = [element.value !== undefined && element.value !== element.label ? `value ${JSON.stringify(element.value)}` : "", element.selected ? "selected" : "", element.disabled ? "disabled" : "", element.id ? `id ${element.id}` : ""].filter(Boolean);
    lines.push(`${element.role}${element.label ? ` ${JSON.stringify(element.label)}` : ""} at ${Math.round(element.x + element.width / 2)},${Math.round(element.y + element.height / 2)} (${element.width}×${element.height})${notes.length ? `, ${notes.join(", ")}` : ""}`);
  }
  return lines.join("\n");
}
