import assert from "node:assert/strict";

export function domGlobals() {
  return {
    HTMLElement: Object.getOwnPropertyDescriptor(globalThis, "HTMLElement"),
    Node: Object.getOwnPropertyDescriptor(globalThis, "Node"),
  };
}

export function assertBuildGlobals(before: ReturnType<typeof domGlobals>) {
  assert.deepEqual(
    domGlobals(),
    before,
    "the site build leaves DOM globals alone",
  );
}
