/*
 * An `options` fence: the choices an agent puts to the person, side by side.
 * It is plain lines, not JSON, so it can be drawn while it is still being
 * written and still reads well where nothing draws it.
 */

export interface ReplyOption { name: string; recommended?: true; about: string; gains: string[]; costs: string[] }

export const OPTIONS_MOST = 4;

/** The options written so far, or undefined when the lines are something else. */
export function readOptions(code: string): ReplyOption[] | undefined {
  const options: ReplyOption[] = [];
  for (const raw of code.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const heading = /^#+\s+(.+)$/.exec(line);
    if (heading) {
      const name = heading[1]!.replace(/\s*\(recommended\)$/i, "");
      options.push({ name, ...(name === heading[1] ? {} : { recommended: true }), about: "", gains: [], costs: [] });
      continue;
    }
    const option = options.at(-1);
    if (!option) return undefined;
    const point = /^([+-])\s+(.+)$/.exec(line);
    if (point) option[point[1] === "+" ? "gains" : "costs"].push(point[2]!);
    else if (!/^[+#-]+$/.test(line)) option.about = `${option.about} ${line}`.trim();
  }
  return options.length && options.length <= OPTIONS_MOST ? options : undefined;
}
