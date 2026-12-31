#!/usr/bin/env node
/*
 * Draws every copy of Capsule's mark from the shapes below, so that all of them
 * stay one drawing, and the Mac installer's window, which opens the mark out.
 * Run with: pnpm icons
 *
 * Its lines are fine, so it is drawn twice: in full, and with fewer, heavier
 * lines for a menu bar or a tab, where the full one turns to grey.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";
import { resolveElectronBinary } from "./electron-path.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const INK = "#f5f5f2";

const mirrored = (at, ...shapes) => shapes.map((d) => `<path d="${d}"/><path d="${d}" transform="matrix(-1 0 0 1 ${at * 2} 0)"/>`).join("");
const svg = (box, width, lines, more = "") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}"><g fill="none" stroke="#000" stroke-width="${width}">${lines}</g>${more}</svg>\n`;

const FULL = 552;
const full = (width) => svg(`236 233 ${FULL} ${FULL}`, width, `<path d="M275 256H749M454.5 498H569.5V526H454.5Z"/><g stroke-linejoin="bevel">${mirrored(512,
  "M275 256C427 256 509.5 351 509.5 498", "M468.5 498C468.5 470 431 434.5 411 418.5L275 308C428 308 490.5 455 490.5 498",
  "M512 526C512 580 468.5 702 461 762", "M490 526C490 594 386 695 357 762")}</g><path stroke-miterlimit="6" d="M468.5 526C468.5 549 438 582 422 596L249 762H775L602 596C586 582 555.5 549 555.5 526"/>`);
/** On a grid of 36, so its level lines land on whole pixels at 18 and 36. */
const SMALL = svg("0 0 36 36", 2, `<path d="M2 3H34"/>${mirrored(18, "M2 3C12 3 17 9 17 16", "M2.6 8L9.4 12.4C11.8 14 14 14.6 14 17", "M17.4 20C17 25 15 29 14 33")}<path stroke-miterlimit="6" d="M14 19C14 21.6 12.3 23.4 11 24.6L2.8 33H33.2L25 24.6C23.7 23.4 22 21.6 22 19"/>`, `<path d="M12 16H24V20H12Z"/>`);
/** The drawing for a mark this many pixels wide: its lines never get thinner than a pixel and a third. */
const markAt = (size) => size < 40 ? SMALL : full(Math.max(11, Math.round(1.35 * FULL / size)));

/** Apple's continuous corner, which has no seam where the curve meets the side. */
function tile(size, inset) {
  const [side, r] = [size - inset * 2, (size - inset * 2) * 0.2237];
  const corner = [[1.52866, 0], [1.08849, 0], [0.86841, 0], [0.66993, 0.0655], [0.63149, 0.07491], [0.37282, 0.16906], [0.16906, 0.37282], [0.07491, 0.63149], [0, 0.86841], [0, 1.08849], [0, 1.52866]];
  const turn = [([x, y]) => [size - inset - x * r, inset + y * r], ([x, y]) => [size - inset - y * r, size - inset - x * r], ([x, y]) => [inset + x * r, size - inset - y * r], ([x, y]) => [inset + y * r, inset + x * r]];
  return { side, d: turn.map((place, at) => {
    const p = corner.map((point) => place(point).map((value) => value.toFixed(3)).join(" "));
    return `${at ? "L" : "M"}${p[0]}C${p[1]} ${p[2]} ${p[3]}L${p[4]}C${p[5]} ${p[6]} ${p[7]}C${p[8]} ${p[9]} ${p[10]}`;
  }).join("") + "Z" };
}

/** What to draw: a mark `mark` wide in the middle of a `size` picture, on a tile, a filled square or nothing. */
const icon = (size, { inset = 0, ground = "tile", share = size <= 64 ? 0.72 : 0.62, ink = INK, small = false } = {}) => ({ size, inset, ground, ink, share, small });
/** Apple's grid: the tile is 824 of 1024, so it is as large as its neighbours in the Dock. */
const mac = (size) => icon(size, { inset: Math.round(size * (100 / 1024)) });
const bare = (size, share, ink = "#000") => icon(size, { ground: "none", share, ink });

/**
 * The Mac installer's window: the mark on its side, its tie between the app and
 * the folder. `app`, `folder` and `y` are the icons' places in
 * electron-builder.yml, so move them together. The ground is light because
 * Finder writes the names in black over a picture, in dark mode too, and it is
 * larger than the window because Finder may open it at a size of its own.
 */
function installer({ width, height, app, folder, y }) {
  const [middle, dark] = [width / 2, "#1a1a18"];
  const ends = [-500, -362, -254, -170, -106, -58, -24, 24, 58, 106, 170, 254, 362, 500];
  const folds = [-1, 1].map((side) => ends.map((end, at) => {
    const tie = y + (at - (ends.length - 1) / 2) * 1.3;
    const points = [[13, tie], [middle * 0.24, tie], [middle * 0.52, y + end * 0.56], [middle + 30, y + end], [middle * 2.5, y + end * 2.16]];
    return points.map(([x, down]) => `${middle + side * x} ${down}`);
  }));
  const out = ([a, b, c, d, e]) => `M${a}C${b} ${c} ${d}L${e}`;
  const back = ([a, b, c, d, e]) => `L${e}L${d}C${c} ${b} ${a}Z`;
  const fade = (id, stops) => `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${middle}" cy="${y}" r="${middle}">${stops.map(([at, opacity]) => `<stop offset="${at}" stop-color="${dark}" stop-opacity="${opacity}"/>`).join("")}</radialGradient>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width * BLEED} ${height * BLEED}"><defs>
    <linearGradient id="ground" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2="${height}"><stop stop-color="#f6f5f1"/><stop offset="1" stop-color="#e4e3db"/></linearGradient>
    ${fade("fold", [[0, 0.17], [0.12, 0.17], [0.45, 0.07], [1, 0.027]])}${fade("line", [[0, 0.5], [0.35, 0.28], [1, 0.125]])}
    <radialGradient id="quiet"><stop offset="0.3" stop-opacity="0.85"/><stop offset="1" stop-opacity="0"/></radialGradient>
    <mask id="names"><rect width="100%" height="100%" fill="#fff"/>${[app, folder].map((x) => `<ellipse cx="${x}" cy="${y + 64}" rx="110" ry="46" fill="url(#quiet)"/>`).join("")}</mask></defs>
    <rect width="100%" height="100%" fill="url(#ground)"/>
    <g fill="url(#fold)">${folds.map((side) => side.slice(1).map((edge, at) => at % 2 ? "" : `<path d="${out(side[at])}${back(edge)}"/>`).join("")).join("")}</g>
    <g fill="none" stroke="url(#line)" mask="url(#names)">${folds.flat().map((edge) => `<path d="${out(edge)}"/>`).join("")}</g>
    <g fill="none" stroke="${dark}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M${app + 78} ${y}H${folder - 82}m-10 -9l10 9l-10 9"/><rect x="${middle - 13}" y="${y - 11}" width="26" height="22" rx="2" fill="#f1f0eb"/></g>
    <text x="${middle}" y="348" text-anchor="middle" font-family="-apple-system, system-ui" font-size="17" font-weight="600" letter-spacing="-0.2" fill="${dark}">Drag Capsule into Applications</text></svg>`;
}
const BLEED = 1.4;

/** The App Store refuses an icon that could be see-through, and a canvas always writes one that could be. */
function opaquePng(size, pixels) {
  const number = (value) => { const bytes = Buffer.alloc(4); bytes.writeUInt32BE(value); return bytes; };
  const chunk = (name, data) => { const body = Buffer.concat([Buffer.from(name), data]); return Buffer.concat([number(data.length), body, number(crc32(body))]); };
  const rows = Array.from({ length: size }, (_, y) => Buffer.concat([Buffer.alloc(1), pixels.subarray(y * size * 3, (y + 1) * size * 3)]));
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", Buffer.concat([number(size), number(size), Buffer.from([8, 2, 0, 0, 0])])),
    chunk("IDAT", deflateSync(Buffer.concat(rows), { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

if (!process.versions.electron) {
  const profile = mkdtempSync(path.join(tmpdir(), "capsule-icons-"));
  try {
    const { status } = spawnSync(resolveElectronBinary(), [`--user-data-dir=${profile}`, fileURLToPath(import.meta.url)], { stdio: "inherit" });
    process.exitCode = status ?? 1;
  } finally { rmSync(profile, { recursive: true, force: true }); }
} else {
  const { app, BrowserWindow } = await import("electron");
  // Electron is ready only once this module has loaded, so waiting for it here would never end.
  void app.whenReady().then(() => drawAll(app, BrowserWindow)).catch((error) => { console.error(error); app.exit(1); });
}

async function drawAll(app, BrowserWindow) {
  const window = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await window.loadURL("data:text/html,<body>");
  const draw = async (file, picture) => {
    const { side, d } = tile(picture.size, picture.inset);
    const mark = Math.round(side * picture.share);
    // An even margin on both sides, or a small mark sits off the middle.
    const width = mark + ((picture.size - mark) % 2);
    const drawn = await window.webContents.executeJavaScript(`(async ({ size, inset, ground, ink }, d, svg, width) => {
      const layer = () => { const canvas = document.createElement("canvas"); canvas.width = canvas.height = size; return canvas.getContext("2d"); };
      const [out, glyph, image] = [layer(), layer(), new Image()];
      await new Promise((done, fail) => { image.onload = done; image.onerror = fail; image.src = "data:image/svg+xml," + encodeURIComponent(svg); });
      if (ground !== "none") {
        const shade = out.createLinearGradient(0, inset, 0, size - inset);
        shade.addColorStop(0, "#1e1e1e"); shade.addColorStop(1, "#101010");
        out.fillStyle = shade;
        if (ground === "tile") out.fill(new Path2D(d)); else out.fillRect(0, 0, size, size);
      }
      glyph.drawImage(image, (size - width) / 2, (size - width) / 2, width, width);
      glyph.globalCompositeOperation = "source-in";
      glyph.fillStyle = ink; glyph.fillRect(0, 0, size, size);
      out.drawImage(glyph.canvas, 0, 0);
      if (ground === "square") return Array.from(out.getImageData(0, 0, size, size).data.filter((_, at) => at % 4 < 3));
      return out.canvas.toDataURL("image/png");
    })(${JSON.stringify(picture)}, ${JSON.stringify(d)}, ${JSON.stringify(picture.small ? SMALL : markAt(width))}, ${width})`);
    writeFileSync(file, typeof drawn === "string" ? Buffer.from(drawn.slice(drawn.indexOf(",") + 1), "base64") : opaquePng(picture.size, Buffer.from(drawn)));
  };

  const [build, renderer, assets] = ["apps/desktop/build", "apps/desktop/src/renderer", "apps/ios/Capsule/Resources/Assets.xcassets"].map((folder) => path.join(root, folder));
  writeFileSync(path.join(renderer, "src/mark.svg"), full(12));
  writeFileSync(path.join(renderer, "src/mark-small.svg"), SMALL);
  const pictures = [
    [path.join(root, "assets/logo.png"), icon(1024)],
    [path.join(build, "icon.png"), mac(1024)],
    [path.join(renderer, "public/icon.png"), mac(256)],
    // A browser tab has no room for that margin.
    [path.join(renderer, "public/favicon.png"), icon(64, { small: true })],
    [path.join(build, "trayTemplate.png"), bare(18, 1)],
    [path.join(build, "trayTemplate@2x.png"), bare(36, 1)],
    [path.join(assets, "AppIcon.appiconset/AppIcon.png"), icon(1024, { ground: "square" })],
    // iOS puts its own dark ground, or the person's tint, behind these two.
    [path.join(assets, "AppIcon.appiconset/AppIcon-Dark.png"), bare(1024, 0.62, INK)],
    [path.join(assets, "AppIcon.appiconset/AppIcon-Tinted.png"), bare(1024, 0.62, "#fff")],
    [path.join(assets, "LaunchMark.imageset/LaunchMark.png"), bare(360, 0.84, INK)],
    [path.join(assets, "Mark.imageset/Mark.png"), bare(96, 1)],
    [path.join(root, "apps/ios/CapsuleWidgets/Assets.xcassets/Mark.imageset/Mark.png"), bare(96, 1)],
  ];
  for (const [file, picture] of pictures) await draw(file, picture);

  const place = { width: 920, height: 436, app: 262, folder: 658, y: 186 };
  for (const scale of [1, 2]) {
    const [width, height] = [place.width, place.height].map((side) => Math.round(side * BLEED) * scale);
    const drawn = await window.webContents.executeJavaScript(`(async () => {
      const [canvas, image] = [document.createElement("canvas"), new Image(${width}, ${height})];
      canvas.width = ${width}; canvas.height = ${height};
      image.src = "data:image/svg+xml," + encodeURIComponent(${JSON.stringify(installer(place))}); await image.decode();
      canvas.getContext("2d").drawImage(image, 0, 0, ${width}, ${height});
      return canvas.toDataURL("image/png").split(",")[1];
    })()`);
    writeFileSync(path.join(build, `dmg-background${scale === 2 ? "@2x" : ""}.png`), Buffer.from(drawn, "base64"));
  }

  const iconset = path.join(app.getPath("userData"), "Capsule.iconset");
  mkdirSync(iconset);
  for (const size of [16, 32, 128, 256, 512]) for (const scale of [1, 2]) await draw(path.join(iconset, `icon_${size}x${size}${scale === 2 ? "@2x" : ""}.png`), mac(size * scale));
  execFileSync("iconutil", ["-c", "icns", "-o", path.join(build, "icon.icns"), iconset]);
  console.log(`Drew ${pictures.length} pictures, two drawings, the installer window and icon.icns.`);
  app.exit(0);
}
