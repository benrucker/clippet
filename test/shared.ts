// Loaded before every test. The app's source imports its shared files as
// "@shared/...", which the bundler understands and Node does not. This tells Node
// where they are, so that a test can load a source file that imports one.

import { registerHooks } from "node:module";

const SHARED = new URL("../src/shared/", import.meta.url);

registerHooks({
  resolve: (specifier, context, nextResolve) =>
    nextResolve(
      specifier.startsWith("@shared/") ? new URL(`${specifier.slice("@shared/".length)}.ts`, SHARED).href : specifier,
      context,
    ),
});
