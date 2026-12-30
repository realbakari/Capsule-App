import { expect, it } from "vitest";
import { publicNetworkAddress } from "./network-address.js";

it.each(["127.0.0.1", "10.0.0.1", "169.254.169.254", "192.168.1.1", "100.64.0.1", "0.0.0.0", "224.1.1.1", "::1", "::ffff:127.0.0.1", "fc00::1", "fe80::1", "2001:db8::1", "2002:7f00:1::", "example.com"])("does not take %s for a public address", (address) => {
  expect(publicNetworkAddress(address)).toBe(false);
});

it.each(["1.1.1.1", "2606:4700:4700::1111"])("takes %s for a public address", (address) => {
  expect(publicNetworkAddress(address)).toBe(true);
});
