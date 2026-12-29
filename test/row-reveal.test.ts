import assert from "node:assert/strict";
import test from "node:test";
import { rowReveal } from "../src/receiver/channels/row-reveal.ts";

const display = {
  body: { top: 2, bottom: 4, left: 2, width: 4 },
  cols: 8,
  still: false,
};
const start = 1000;

type Sample = [
  elapsed: number,
  visible: string[],
  head: [col: number, row: number, text: string, brightness: number] | null,
  pace: number | null,
];

function check(style: "cell" | "row", ms: number, samples: Sample[]) {
  for (const [elapsed, visible, head, pace] of samples) {
    const frame = rowReveal(display, start + elapsed, start, ms, style);
    const at = `at ${elapsed} ms`;
    assert.equal(frame?.pace ?? null, pace, at);
    const actualHead = frame?.head;
    assert.deepEqual(
      actualHead
        ? [
            actualHead.col,
            actualHead.row,
            actualHead.text,
            actualHead.brightness,
          ]
        : null,
      head,
      at,
    );
    // Sample one row on each side of the body as well as every body cell.
    const cells = Array.from({ length: 5 }, (_, i) =>
      Array.from({ length: display.cols }, (_, col) =>
        (frame?.mask(col, i + 1) ?? true) ? "x" : ".",
      ).join(""),
    );
    assert.deepEqual(cells, ["xxxxxxxx", ...visible, "xxxxxxxx"], at);
  }
  assert.equal(
    rowReveal({ ...display, still: true }, start, start, ms, style),
    null,
  );
  assert.equal(rowReveal(display, start, null, ms, style), null);
}

const full = ["xxxxxxxx", "xxxxxxxx", "xxxxxxxx"];

test("the teleprinter reveals cells up to its head, one row every 38 ms", () => {
  check("cell", 38, [
    [-0.01, full, null, null],
    [0, ["xx......", "........", "........"], [2, 2, "█", 0.7], 16],
    [19, ["xxxx....", "........", "........"], [4, 2, "█", 0.7], 16],
    [37.99, ["xxxxx...", "........", "........"], [5, 2, "█", 0.7], 16],
    [38, ["xxxxxxxx", "xx......", "........"], [2, 3, "█", 0.7], 16],
    [76, ["xxxxxxxx", "xxxxxxxx", "xx......"], [2, 4, "█", 0.7], 16],
    [95, ["xxxxxxxx", "xxxxxxxx", "xxxx...."], [4, 4, "█", 0.7], 16],
    [113.99, ["xxxxxxxx", "xxxxxxxx", "xxxxx..."], [5, 4, "█", 0.7], 16],
    [114, full, null, null],
    [114.01, full, null, null],
  ]);
});

test("the wipe reveals whole rows and runs for 560 ms, including the time past the last row", () => {
  check("row", 560, [
    [-0.01, full, null, null],
    [0, ["........", "........", "........"], [0, 2, "████████", 0.16], 16],
    [70, ["........", "........", "........"], [0, 2, "████████", 0.16], 16],
    [
      139.99,
      ["........", "........", "........"],
      [0, 2, "████████", 0.16],
      16,
    ],
    [140, ["xxxxxxxx", "........", "........"], [0, 3, "████████", 0.16], 16],
    [280, ["xxxxxxxx", "xxxxxxxx", "........"], [0, 4, "████████", 0.16], 16],
    [350, ["xxxxxxxx", "xxxxxxxx", "........"], [0, 4, "████████", 0.16], 16],
    [
      419.99,
      ["xxxxxxxx", "xxxxxxxx", "........"],
      [0, 4, "████████", 0.16],
      16,
    ],
    [420, full, null, 16],
    [559.99, full, null, 16],
    [560, full, null, null],
    [560.01, full, null, null],
  ]);
  const oneRow = { ...display, body: { ...display.body, bottom: 2 } };
  assert.equal(rowReveal(oneRow, start + 279, start, 560, "row")?.head?.row, 2);
  assert.equal(rowReveal(oneRow, start + 280, start, 560, "row")?.head, null);
  assert.equal(rowReveal(oneRow, start + 559, start, 560, "row")?.pace, 16);
  assert.equal(rowReveal(oneRow, start + 560, start, 560, "row"), null);
});
