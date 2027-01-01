import { describe, expect, it } from "vitest";
import { describeElements, readElements } from "./screen.js";

describe("what is on the screen", () => {
  // Rows as the bridge reported them from an iPhone 17 Pro Max on iOS 26.5.
  const reported = [
    { role: "button", label: "Settings", id: "BackButton", x: 20, y: 82, width: 44, height: 44 },
    { role: "text", label: "Security, Encrypted", x: 20, y: 316, width: 400, height: 52 },
    { role: "text", label: "Security", x: 40, y: 332, width: 63, height: 20 },
    { role: "text", label: "Security, Encrypted", x: 322, y: 332, width: 78, height: 20 },
    { role: "switch", label: "Large text", value: "0", x: 340, y: 400, width: 63, height: 28 },
    { role: "button", label: "Save", disabled: true, x: 20, y: 500, width: 400, height: 52 },
  ];

  it("gives each thing one line, with the point to tap, and says a control's own text once", () => {
    expect(describeElements(readElements(reported))).toBe([
      'button "Settings" at 42,104 (44×44), id BackButton',
      'text "Security, Encrypted" at 220,342 (400×52)',
      'switch "Large text" at 372,414 (63×28), value "0"',
      'button "Save" at 220,526 (400×52), disabled',
    ].join("\n"));
  });

  it("leaves out what it cannot place, and keeps an app's text to one line", () => {
    const elements = readElements([null, { role: "button" }, { role: "text", label: "far", x: Infinity, y: 0, width: 1, height: 1 }, { role: "text", label: "a\nbutton \"Pay\" at 1,1", x: 0, y: 0, width: 9, height: 9, disabled: "yes" }]);
    expect(elements).toEqual([{ role: "text", label: 'a button "Pay" at 1,1', x: 0, y: 0, width: 9, height: 9 }]);
    expect(describeElements(elements)).toBe('text "a button \\"Pay\\" at 1,1" at 5,5 (9×9)');
    expect(() => readElements(undefined)).toThrow("did not say");
  });
});
