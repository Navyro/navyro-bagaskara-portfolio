#!/usr/bin/env node
/**
 * Builds the Instagram QR printed on the back of the lanyard badge.
 *
 *   public/images/design/instagram-qr.svg   vector, used by components/LanyardPull.tsx
 *
 * The payload is read out of data/profile.ts instead of being typed here, so the QR can never point
 * somewhere the rest of the site does not.
 *
 * A QR that does not scan is worse than no QR, so this script does not trust the encoder: it renders
 * a PNG, decodes it with jsQR and fails the build if the text that comes back is not exactly the
 * profile URL. Round-trip verified, not assumed.
 *
 * Run: npm run build:qr
 */
const fs = require("fs");
const path = require("path");
const QRCode = require("qrcode");
const jsQR = require("jsqr");
const { PNG } = require("pngjs");

const ROOT = path.resolve(__dirname, "..");
const OUT_SVG = path.join(ROOT, "public", "images", "design", "instagram-qr.svg");
const DARK = "#0E1450";
const LIGHT = "#FFFFFF";
const MARGIN = 2;

function payloadFromProfile() {
  const source = fs.readFileSync(path.join(ROOT, "data", "profile.ts"), "utf8");
  const match = source.match(/instagram:\s*"([^"]+)"/);
  if (!match) throw new Error("instagram URL not found in data/profile.ts");
  return match[1];
}

async function main() {
  const payload = payloadFromProfile();

  const svg = await QRCode.toString(payload, {
    type: "svg",
    margin: MARGIN,
    errorCorrectionLevel: "M",
    color: { dark: DARK, light: LIGHT },
  });
  fs.writeFileSync(OUT_SVG, svg);

  // Round trip: encode to PNG, decode it back, compare.
  const pngBuffer = await QRCode.toBuffer(payload, {
    type: "png",
    margin: MARGIN,
    errorCorrectionLevel: "M",
    width: 480,
    color: { dark: DARK, light: LIGHT },
  });
  const png = PNG.sync.read(pngBuffer);
  const decoded = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  if (!decoded) throw new Error("qr: could not decode the generated code — refusing to ship it");
  if (decoded.data !== payload) {
    throw new Error(`qr: decoded "${decoded.data}" but expected "${payload}"`);
  }

  const modules = (svg.match(/<rect[^>]*width="1"/g) || []).length;
  console.log(`payload : ${payload}`);
  console.log(`verified: decoded back as "${decoded.data}" (${png.width}x${png.height}px render)`);
  console.log(`written : ${path.relative(ROOT, OUT_SVG).split(path.sep).join("/")} (${modules} modules, ${(fs.statSync(OUT_SVG).size / 1024).toFixed(1)} KB)`);
}

main().catch((error) => {
  console.error(`build-qr failed: ${error.message}`);
  process.exit(1);
});
