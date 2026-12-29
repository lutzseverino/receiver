import { availableParallelism } from "node:os";

// Receiver occupies one file slot but opens a browser per active group.
// With software WebGL the peak is (files - 1) + receiver browsers.
export function testConcurrency(cpus = availableParallelism()) {
  if (cpus < 8) return { files: 1, receiver: 1 };
  if (cpus < 12) return { files: 2, receiver: 1 };
  if (cpus < 16) return { files: 3, receiver: 2 };
  return { files: 4, receiver: 3 };
}
