import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    testTimeout: 120_000,
    hookTimeout: 120_000,
    pool: "forks",
    maxWorkers: 1,
    isolate: false,
    globalSetup: ["./test/setup.ts"],
    include: ["test/**/*.spec.ts"],
    reporters: ["verbose"],
  },
})
