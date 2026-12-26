import { describe, expect, it } from "vitest";
import { compareVersions, isNewerRelease, parseVersion, pickReleaseAsset } from "./version.js";

describe("parseVersion", () => {
  it("accepts the tag shapes this project produces", () => {
    expect(parseVersion("v1.2.3")).toEqual({ major: 1, minor: 2, patch: 3, pre: [] });
    expect(parseVersion("1.2.3")).toEqual({ major: 1, minor: 2, patch: 3, pre: [] });
    expect(parseVersion("0.1")).toEqual({ major: 0, minor: 1, patch: 0, pre: [] });
    expect(parseVersion("1.2.3-beta.2")?.pre).toEqual(["beta", "2"]);
  });

  it("returns nothing for a tag it cannot read", () => {
    expect(parseVersion("nightly")).toBeUndefined();
    expect(parseVersion("release-2026-09-01")).toBeUndefined();
    expect(parseVersion("")).toBeUndefined();
  });
});

describe("compareVersions", () => {
  const v = (value: string) => parseVersion(value)!;

  it("orders by major, then minor, then patch", () => {
    expect(compareVersions(v("2.0.0"), v("1.9.9"))).toBe(1);
    expect(compareVersions(v("1.2.0"), v("1.10.0"))).toBe(-1); // not string order
    expect(compareVersions(v("1.2.3"), v("1.2.3"))).toBe(0);
  });

  it("ranks a final release above its own prerelease", () => {
    expect(compareVersions(v("1.2.0"), v("1.2.0-rc.1"))).toBe(1);
    expect(compareVersions(v("1.2.0-rc.1"), v("1.2.0"))).toBe(-1);
  });

  it("orders prerelease identifiers numerically where they are numbers", () => {
    expect(compareVersions(v("1.0.0-rc.2"), v("1.0.0-rc.10"))).toBe(-1);
    expect(compareVersions(v("1.0.0-alpha"), v("1.0.0-beta"))).toBe(-1);
  });

  it("treats a longer prerelease as later when the prefix matches", () => {
    expect(compareVersions(v("1.0.0-rc.1.1"), v("1.0.0-rc.1"))).toBe(1);
  });
});

describe("isNewerRelease", () => {
  it("offers a genuinely newer release", () => {
    expect(isNewerRelease("v0.2.0", "0.1.0")).toBe(true);
  });

  it("does not offer the version already running, or an older one", () => {
    expect(isNewerRelease("v0.1.0", "0.1.0")).toBe(false);
    expect(isNewerRelease("v0.0.9", "0.1.0")).toBe(false);
  });

  it("says no when either side cannot be read, rather than guessing", () => {
    // Sending someone to a download page for an update that is not there is
    // worse than saying nothing.
    expect(isNewerRelease("nightly", "0.1.0")).toBe(false);
    expect(isNewerRelease("v0.2.0", "unknown")).toBe(false);
  });
});

describe("pickReleaseAsset", () => {
  const asset = (name: string) => ({
    name,
    browser_download_url: `https://example.com/${name}`,
    size: 1024,
  });

  it("picks the build for this Mac", () => {
    // The release page lists several files. Leaving someone to work out which
    // is theirs is the step where updating stops happening.
    const assets = [asset("Capsule-0.2.0-arm64.dmg"), asset("Capsule-0.2.0-x64.dmg")];
    expect(pickReleaseAsset(assets, "arm64")?.name).toBe("Capsule-0.2.0-arm64.dmg");
    expect(pickReleaseAsset(assets, "x64")?.name).toBe("Capsule-0.2.0-x64.dmg");
  });

  it("takes a universal build for either", () => {
    const assets = [asset("Capsule-0.2.0-universal.dmg")];
    expect(pickReleaseAsset(assets, "arm64")?.name).toBe("Capsule-0.2.0-universal.dmg");
    expect(pickReleaseAsset(assets, "x64")?.name).toBe("Capsule-0.2.0-universal.dmg");
  });

  it("does not offer an unlabelled build to an Apple Silicon Mac", () => {
    // A dmg with no architecture in its name is the Intel one; handing it to
    // an arm64 Mac is a download that will not run.
    const assets = [asset("Capsule-0.2.0.dmg")];
    expect(pickReleaseAsset(assets, "x64")?.name).toBe("Capsule-0.2.0.dmg");
    expect(pickReleaseAsset(assets, "arm64")).toBeUndefined();
  });

  it("ignores everything that is not an installer", () => {
    const assets = [asset("SHA256SUMS.txt"), asset("Capsule-0.2.0-arm64.zip")];
    expect(pickReleaseAsset(assets, "arm64")).toBeUndefined();
  });
});

it("reads past build metadata, which does not change the order", () => {
  expect(parseVersion("1.3.0+build.5")).toEqual({ major: 1, minor: 3, patch: 0, pre: [] });
  expect(parseVersion("1.3.0-rc.1+5")?.pre).toEqual(["rc", "1"]);
});
