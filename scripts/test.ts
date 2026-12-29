import { execFileSync } from "node:child_process";
import { globSync } from "node:fs";
import { run } from "node:test";
import { spec } from "node:test/reporters";
import { testConcurrency } from "../test/support/concurrency.ts";

// Run validation's normal build before importing the test helper, which
// switches projects to fixtures even when the caller uses live data.
const build = process.argv.includes("--build");
const freshFixtureBuild = build && process.env.SITE_PROJECTS === "fixture";
if (build) {
  const env = { ...process.env };
  if (freshFixtureBuild) {
    const check = new URL("../test/support/check-build.ts", import.meta.url);
    env.NODE_OPTIONS = [env.NODE_OPTIONS, `--import=${check.href}`]
      .filter(Boolean)
      .join(" ");
  }
  execFileSync("pnpm", ["build"], { stdio: "inherit", env });
}
const { globalSetup } = await import("../test/support/site.ts");

// Node sorts CLI globs alphabetically. Give the longest browser files a
// head start while still discovering every test file, including new ones.
const first = [
  "test/receiver.test.ts",
  "test/plain-pages.test.ts",
  "test/channels.test.ts",
  "test/startup.test.ts",
];
const files = globSync("test/*.test.ts").sort();
const ordered = [
  ...first.filter((file) => files.includes(file)),
  ...files.filter((file) => !first.includes(file)),
];

run({
  files: ordered,
  concurrency: testConcurrency().files,
  setup: () => globalSetup(freshFixtureBuild),
})
  .on("test:fail", () => {
    process.exitCode = 1;
  })
  .pipe(new spec())
  .pipe(process.stdout);
