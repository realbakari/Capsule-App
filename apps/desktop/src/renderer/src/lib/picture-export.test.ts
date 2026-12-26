import { expect, it } from "vitest";
import { pictureBytes, pictureFileName } from "./picture-export";

it("names a saved picture after itself, ending the way its bytes do", () => {
  expect(pictureFileName("shot.png", "image/png")).toBe("shot.png");
  expect(pictureFileName("photo.heic", "image/png")).toBe("photo.png");
  expect(pictureFileName("Login: before/after", "image/jpeg")).toMatch(/^Login\s+before after\.jpg$/);
  expect(pictureFileName("", "image/png")).toBe("Picture.png");
});

it("keeps a photo's own bytes and leaves a drawing to be painted", async () => {
  const blob = pictureBytes(`data:image/jpeg;base64,${btoa("bytes")}`)!;
  expect(blob.type).toBe("image/jpeg");
  expect(await blob.text()).toBe("bytes");
  expect(pictureBytes("data:image/svg+xml;base64,PHN2Zz4=")).toBeUndefined();
  expect(pictureBytes("https://example.com/a.png")).toBeUndefined();
});
