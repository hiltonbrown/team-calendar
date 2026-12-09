import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      {
        find: "@repo/database/system",
        replacement: path.resolve(
          import.meta.dirname,
          "../../packages/database/src/system-client"
        ),
      },
      {
        find: "@repo/database/live-test-fixture",
        replacement: path.resolve(
          import.meta.dirname,
          "../../packages/database/src/live-test-fixture.ts"
        ),
      },
      {
        // Subpath exports that map into src/ must resolve before the
        // directory alias below.
        find: /^@repo\/database\/(tenant-db|tenant-client|test-fixtures\/tenant-scope|is-local-database|runtime-role)$/u,
        replacement: path.resolve(
          import.meta.dirname,
          "../../packages/database/src/$1"
        ),
      },
      {
        find: "@repo",
        replacement: path.resolve(import.meta.dirname, "../../packages"),
      },
      { find: "@", replacement: path.resolve(import.meta.dirname, "./") },
      {
        find: "server-only",
        replacement: path.resolve(
          import.meta.dirname,
          "../../node_modules/.bun/server-only@0.0.1/node_modules/server-only/empty.js"
        ),
      },
    ],
  },
  test: {
    environment: "jsdom",
  },
});
