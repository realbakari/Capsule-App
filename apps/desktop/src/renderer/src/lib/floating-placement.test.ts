import { expect, it } from "vitest";
import { floatingPlacement, originToward } from "./floating-placement";
it("flips a low control upward and keeps its surface within a narrow viewport", () => {
  expect(floatingPlacement({ top: 550, bottom: 580, left: 280, right: 310 }, { width: 400, height: 250 }, { width: 320, height: 600 }, { align: "right" }))
    .toEqual({ left: 8, top: 294, maxWidth: 304, maxHeight: 536 });
});
it("keeps a header menu below its trigger and clips its height to available space", () => {
  expect(floatingPlacement({ top: 10, bottom: 40, left: 20, right: 100 }, { width: 200, height: 900 }, { width: 800, height: 500 }))
    .toEqual({ left: 20, top: 46, maxWidth: 784, maxHeight: 446 });
});
it("stays on the side it opened while its list is filtered", () => {
  const control = { top: 330, bottom: 354, left: 20, right: 200 };
  const place = (height: number, above?: boolean) => floatingPlacement(control, { width: 300, height }, { width: 800, height: 800 }, { preferAbove: true, above, maxHeight: 384 }).top;
  expect(place(384)).toBe(360);
  expect(place(300, false)).toBe(360);
});
it("grows a menu from the edge nearest its trigger", () => {
  const trigger = { top: 10, bottom: 40, left: 20, right: 100 };
  expect(originToward(trigger, { left: 20, top: 46, width: 200, height: 300 })).toBe("40px 0px");
  expect(originToward({ top: 550, bottom: 580, left: 280, right: 310 }, { left: 8, top: 294, width: 304, height: 250 })).toBe("287px 250px");
});
