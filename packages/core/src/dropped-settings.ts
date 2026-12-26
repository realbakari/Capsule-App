import type { AcpConfigOption } from "@capsule/shared";

/**
 * What to tell the person when an agent did not take back every setting a
 * conversation had, such as a model an update removed. Nothing when it did.
 */
export function droppedSettings(
  agent: string,
  asked: Record<string, string | boolean> | undefined,
  kept: Record<string, string | boolean> | undefined,
  options: readonly AcpConfigOption[] = [],
): string | undefined {
  const lines = Object.entries(asked ?? {}).filter(([id]) => kept?.[id] === undefined).slice(0, 4).map(([id, value]) => {
    const option = options.find((item) => item.id === id);
    if (!option) return `${agent} no longer has the ${id} setting (${String(value)}), so its default is used.`;
    const named = (wanted: unknown) => option.choices.find((choice) => choice.value === wanted)?.name;
    const now = named(option.currentValue) ?? option.currentValue ?? "its default";
    return `${agent} ${named(value) ? "didn't accept" : "no longer offers"} ${named(value) ?? String(value)}. Using ${now} instead.`;
  });
  return lines.length ? lines.join(" ") : undefined;
}
