import { expect, it } from "vitest";
import { normalizeCapsuleSettings } from "./runtime.js";
import { httpsAddress } from "./web-app.js";

it("takes an HTTPS address as an origin and nothing else", () => {
  expect(httpsAddress(" https://capsule.example/ ")).toBe("https://capsule.example");
  expect(httpsAddress("https://capsule.example:8443")).toBe("https://capsule.example:8443");
  for (const bad of ["http://capsule.example", "capsule.example", "https://capsule.example/path", "https://user:secret@capsule.example", "https://capsule.example/?a=1", "https://capsule.example/#a", "", undefined, 4]) {
    expect(httpsAddress(bad), String(bad)).toBeUndefined();
  }
});

it("never takes the website for this computer's address", () => {
  for (const site of ["https://www.cpcl.dev", "https://cpcl.dev", "https://WWW.CPCL.DEV", "https://preview.cpcl.dev"]) expect(httpsAddress(site), site).toBeUndefined();
  expect(httpsAddress("https://notcpcl.dev")).toBe("https://notcpcl.dev");
});

it("keeps the web app off until it is turned on in so many words", () => {
  expect(normalizeCapsuleSettings({})).toMatchObject({ remoteHostedApp: false });
  expect(normalizeCapsuleSettings({ remoteHostedApp: "yes" as never }).remoteHostedApp).toBe(false);
  expect(normalizeCapsuleSettings({ remoteHostedApp: true, remotePublicUrl: "https://capsule.example/" })).toMatchObject({ remoteHostedApp: true, remotePublicUrl: "https://capsule.example" });
  expect(normalizeCapsuleSettings({ remotePublicUrl: "http://capsule.example" }).remotePublicUrl).toBeUndefined();
});
