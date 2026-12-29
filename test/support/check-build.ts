// Preloaded for validation's fixture build. Check the process running the
// build script, since pnpm itself never sees Astro's globals.
import { assertBuildGlobals, domGlobals } from "./dom-globals.ts";

if (process.env.npm_lifecycle_event === "build") {
  const before = domGlobals();
  process.once("exit", (code) => {
    if (code !== 0) return;
    try {
      assertBuildGlobals(before);
    } catch (error) {
      // Astro calls process.exit(0). Throwing here can leave that status intact.
      process.exitCode = 1;
      console.error(error);
    }
  });
}
