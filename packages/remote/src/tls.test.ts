import { X509Certificate } from "node:crypto";
import { createSecureContext } from "node:tls";
import { afterEach, expect, it, vi } from "vitest";

const serial = vi.hoisted(() => ({ start: undefined as number[] | undefined, made: "" }));
vi.mock("node:crypto", async (original) => {
  const real = await original<typeof import("node:crypto")>();
  return {
    ...real,
    randomBytes: (size: number) => {
      const bytes = real.randomBytes(size);
      serial.start?.forEach((value, index) => { bytes[index] = value; });
      serial.made = bytes.toString("hex");
      return bytes;
    },
  };
});

import { createTlsIdentity } from "./tls.js";

afterEach(() => { serial.start = undefined; });

// A certificate's serial is random, and DER allows only the shortest form of a
// number: no leading zero byte, except one that keeps a high bit from reading
// as a minus sign.
it.each([
  [[0x00, 0x01]], [[0x00, 0x7f]], [[0x00, 0x80]], [[0x00, 0x00, 0x00, 0x01]], [[0x7f]], [[0x80]],
])("makes a certificate TLS accepts when its serial starts %j", (start) => {
  serial.start = start;
  const { key, cert } = createTlsIdentity("Test computer");
  expect(() => createSecureContext({ key, cert })).not.toThrow();
  expect(BigInt(`0x${new X509Certificate(cert).serialNumber}`)).toBe(BigInt(`0x${serial.made}`));
});
