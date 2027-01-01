import type { SimulatorElement, SimulatorFrame } from "@capsule/shared";
import type { Size } from "./simulator-geometry";

/** Points kept around an element in its picture, so that it is seen where it sits. */
const MARGIN = 16;

export const elementName = (element: SimulatorElement) => {
  const said = element.label ?? element.value ?? element.id;
  const role = element.role[0]!.toUpperCase() + element.role.slice(1);
  return said ? `${role} “${said.length > 60 ? `${said.slice(0, 59)}…` : said}”` : role;
};

/** What the agent is told about a picked element. Its picture goes along as its own attachment. */
export function elementNote(element: SimulatorElement, device: string): string {
  return [
    `# Simulator element: ${elementName(element)}`, "",
    `Device: ${device}`,
    ...(element.label ? [`Label: ${element.label}`] : []),
    ...(element.value ? [`Value: ${element.value}`] : []),
    ...(element.id ? [`Accessibility identifier: ${element.id}`] : []),
    ...(element.disabled ? ["Disabled"] : []), ...(element.selected ? ["Selected"] : []),
    `Position: ${element.x}, ${element.y} pt`,
    `Size: ${element.width} × ${element.height} pt`,
  ].join("\n");
}

/** The element cut out of the frame it was picked on. */
export async function elementPicture(frame: SimulatorFrame, element: SimulatorElement, points: Size): Promise<Uint8Array> {
  const image = new Image();
  image.src = frame.dataUrl;
  await image.decode();
  const scale = image.naturalWidth / points.width;
  const left = Math.max(0, element.x - MARGIN), top = Math.max(0, element.y - MARGIN);
  const width = Math.min(points.width, element.x + element.width + MARGIN) - left, height = Math.min(points.height, element.y + element.height + MARGIN) - top;
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  canvas.getContext("2d")!.drawImage(image, -left * scale, -top * scale);
  return new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer());
}

/**
 * Everything on a held frame as a button in its own place, in reading order,
 * with the smaller ones on top: the one under the pointer is the one picked.
 */
export function SimulatorPicker({ elements, points, onPick }: { elements: SimulatorElement[]; points: Size; onPick: (element: SimulatorElement) => void }) {
  const bySize = [...elements].sort((a, b) => b.width * b.height - a.width * a.height);
  const part = (value: number, whole: number) => `${(value / whole) * 100}%`;
  return (
    <div className="simulator-pick" role="group" aria-label="Pick an element">
      {elements.map((element, index) => (
        <button
          key={index} type="button" aria-label={elementName(element)} title={elementName(element)}
          style={{ left: part(element.x, points.width), top: part(element.y, points.height), width: part(element.width, points.width), height: part(element.height, points.height), zIndex: bySize.indexOf(element) + 1 }}
          onClick={() => onPick(element)}
        />
      ))}
    </div>
  );
}
