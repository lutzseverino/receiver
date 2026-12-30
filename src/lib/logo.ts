// Round 13's logoBits, sampled at build time so the dots are ready as
// soon as the receiver reads the HTML layer.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

export type Logo = { src: string; card: string; wide: string; narrow: string };

// Astro bundles this module away from the assets. Plain Node runs it in place.
declare const __LOGOS_DIRECTORY__: string | undefined;
const directory =
  typeof __LOGOS_DIRECTORY__ === "string"
    ? __LOGOS_DIRECTORY__
    : fileURLToPath(new URL("../assets/logos/", import.meta.url));

export async function buildLogo(repo: string, file: string): Promise<Logo> {
  try {
    return await logoImages(await readFile(path.join(directory, file)));
  } catch (cause) {
    throw new Error(`${repo}: cannot read logo ${file} as an image.`, {
      cause,
    });
  }
}

function lit(rgba: Buffer, i: number) {
  const offset = i * 4;
  const luminance =
    30 * rgba[offset]! + 59 * rgba[offset + 1]! + 11 * rgba[offset + 2]!;
  return luminance * rgba[offset + 3]! > 110 * 100 * 255;
}

/** Find the lit bounds on a 128-dot sample, then scale the original.
 * Containing that rectangle in a square centres the shorter dimension. */
export async function logoImages(file: Buffer): Promise<Logo> {
  const image = sharp(file, { autoOrient: true }).ensureAlpha();
  const {
    autoOrient: { width, height },
  } = await image.metadata();
  const { data, info } = await image
    .clone()
    .resize(128, 128, { fit: "inside" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  let left = info.width,
    top = info.height,
    right = 0,
    bottom = 0;
  for (let i = 0; i < info.width * info.height; i++) {
    if (!lit(data, i)) continue;
    const x = i % info.width,
      y = Math.floor(i / info.width);
    left = Math.min(left, x);
    right = Math.max(right, x + 1);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y + 1);
  }
  if (right > left) {
    const x = Math.floor((left * width) / info.width);
    const y = Math.floor((top * height) / info.height);
    image.extract({
      left: x,
      top: y,
      width: Math.ceil((right * width) / info.width) - x,
      height: Math.ceil((bottom * height) / info.height) - y,
    });
  }
  const square = (size: number) =>
    image
      .clone()
      .resize(size, size, { fit: "contain", background: "transparent" });
  // Pack each row left to right, high bit first.
  async function bits(size: number) {
    const rgba = await square(size).raw().toBuffer();
    const packed = Buffer.alloc((size * size) / 8);
    for (let i = 0; i < size * size; i++)
      if (lit(rgba, i)) packed[i >> 3] |= 128 >> (i & 7);
    return packed.toString("base64");
  }
  const png = await square(128).png().toBuffer();
  return {
    src: `data:image/png;base64,${png.toString("base64")}`,
    card: await bits(32),
    wide: await bits(64),
    narrow: await bits(40),
  };
}
