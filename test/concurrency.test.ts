import assert from "node:assert/strict";
import { test } from "node:test";
import { testConcurrency } from "./support/concurrency.ts";

test("small runners run only one browser at a time, including Receiver groups", () => {
  for (const cpus of [1, 2, 3, 4, 7])
    assert.deepEqual(testConcurrency(cpus), { files: 1, receiver: 1 });
});

test("file and Receiver limits scale together up to the 16-CPU limits", () => {
  assert.deepEqual(testConcurrency(8), { files: 2, receiver: 1 });
  assert.deepEqual(testConcurrency(12), { files: 3, receiver: 2 });
  assert.deepEqual(testConcurrency(16), { files: 4, receiver: 3 });
  assert.deepEqual(testConcurrency(32), { files: 4, receiver: 3 });
});
