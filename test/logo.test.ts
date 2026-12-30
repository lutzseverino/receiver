import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { buildLogo, logoImages } from "../src/lib/logo.ts";

test("the lit shape fills the square, centred, with only luminance times alpha above 110 lit", async () => {
  // A 32 by 16 strip, off centre in a transparent file. At card size
  // it spans all 32 columns of the middle 16 rows without resampling.
  const pixels = Buffer.alloc(128 * 128 * 4);
  for (let y = 10; y < 26; y++)
    for (let x = 20; x < 52; x++)
      pixels.set([255, 255, 255, 255], (y * 128 + x) * 4);
  const start = (10 * 128 + 21) * 4;
  pixels.set([110, 110, 110, 255, 111, 111, 111, 255], start);
  pixels.set([255, 255, 255, 110, 255, 255, 255, 111], start + 8);
  pixels.set([255, 0, 0, 255, 0, 255, 0, 255], start + 16);
  const source = await sharp(pixels, {
    raw: { width: 128, height: 128, channels: 4 },
  })
    .png()
    .toBuffer();
  const { card } = await logoImages(source);
  const dots = Buffer.from(card, "base64");
  assert.equal(dots.length, 128);
  assert.deepEqual(dots.subarray(0, 32), Buffer.alloc(32));
  assert.equal(dots[32], 0b10101011);
  assert.deepEqual(dots.subarray(33, 96), Buffer.alloc(63, 255));
  assert.deepEqual(dots.subarray(96), Buffer.alloc(32));
});

test("a missing or unreadable logo fails the build with the repository and file", async () => {
  for (const file of ["missing.png", "../../data/projects.yaml"])
    await assert.rejects(
      buildLogo("example/repo", file),
      (error: Error) =>
        error.message.includes("example/repo") && error.message.includes(file),
    );
});
