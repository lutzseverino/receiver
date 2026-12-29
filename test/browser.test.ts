import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import test from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { Browser } from "./support/browser.ts";

class FixtureWebSocket extends EventTarget {
  constructor() {
    super();
    queueMicrotask(() => this.dispatchEvent(new Event("open")));
  }

  close() {}
}

test("browser close keeps the profile writable until inherited stderr closes", async (t) => {
  const child = Object.assign(new EventEmitter(), {
    stderr: new PassThrough(),
    exitCode: null as number | null,
    signalCode: null,
    kill: () => assert.fail("tried to kill an exited browser"),
  });
  const profileFlag = "--user-data-dir=";
  let profile: string | undefined;
  const spawn = t.mock.method(
    childProcess,
    "spawn",
    (_executable: string, args: string[]) => {
      profile = args
        .find((arg) => arg.startsWith(profileFlag))!
        .slice(profileFlag.length);
      queueMicrotask(() =>
        child.stderr.write("DevTools listening on ws://fixture\n"),
      );
      return child;
    },
  );
  syncBuiltinESMExports();
  t.mock.method(globalThis, "WebSocket", function () {
    return new FixtureWebSocket();
  });
  t.after(() => {
    spawn.mock.restore();
    syncBuiltinESMExports();
    child.stderr.destroy();
    if (profile) rmSync(profile, { recursive: true, force: true });
  });

  // Give teardown an event loop turn without letting a missing close listener
  // leave the test waiting on a pending promise.
  const settles = (operation: Promise<void>) =>
    Promise.race([operation.then(() => true), nextTurn(false)]);

  const browser = await Browser.launch("fixture");
  child.exitCode = 0;
  child.emit("exit", 0, null);

  const closing = browser.close();
  try {
    assert.equal(
      await settles(closing),
      false,
      "profile cleanup finished before child close",
    );
    writeFileSync(join(profile!, "Network Persistent State"), "late write");
  } finally {
    child.stderr.destroy();
    child.emit("close", 0, null);
  }

  assert.equal(await settles(closing), true, "browser teardown did not finish");
  assert.ok(!existsSync(profile!), "browser teardown left the profile behind");
  assert.equal(
    await settles(browser.close()),
    true,
    "second close did not finish",
  );
});
