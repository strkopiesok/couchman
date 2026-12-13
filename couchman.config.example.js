// Example couchman configuration.
//
// Copy this to `couchman.config.js` at your project root (next to the `couch/`
// directory) and edit. The file is plain ESM — no build step.
//
// Credentials never live in this file: they come from COUCHMAN_USER /
// COUCHMAN_PASSWORD, or from the URL. Keep secrets in .env (git-ignored).
//
// `defineConfig` only adds editor types and requires couchman to be installed
// locally (`npm install --save-dev couchman`). If you run couchman only via
// `npx`, drop the import and `export default { ... }` a plain object instead.

import { defineConfig } from "couchman";

export default defineConfig({
  // Named environments. Pick one with `--env=<name>`; if there is exactly one,
  // it is used by default. `url` may come from an env var (undefined is fine
  // for environments you are not currently targeting).
  environments: {
    local: {
      url: "http://127.0.0.1:5984",
    },

    staging: {
      // Credentials can be embedded in the URL (http://user:pass@host:5984) or,
      // preferably, provided via COUCHMAN_USER / COUCHMAN_PASSWORD.
      url: process.env.COUCHMAN_URL,
    },

    prod: {
      url: process.env.COUCHMAN_URL,
      // A protected environment must be confirmed by typing its name on push —
      // `--yes` alone is not enough — and `watch` refuses it outright.
      protected: true,
    },
  },

  // Databases couchman is allowed to manage. Design documents in databases not
  // listed here are left untouched.
  databases: ["mydb"],

  // Transpile target for query-server functions. Default "es5" is safest for
  // older SpiderMonkey builds; raise it only if you know your build supports
  // more, and own the consequences.
  target: "es5",

  // Wrapper form for bundled functions: "iife" (default, a self-contained
  // expression) or "inline" (a plain function literal) for query-server builds
  // that reject the IIFE-returns-function shape.
  wrap: "iife",
});
