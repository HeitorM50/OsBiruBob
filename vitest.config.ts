import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts", "src/**/*.tsx"],
      exclude: [
        "src/**/*.test.ts",
        "src/**/*.test.tsx",
        "src/cli.ts",
        // WebGL2 drawing: jsdom has no GPU, so these are checked in a real browser.
        // The numbers and positions they draw live in bands.ts and layout.ts, which are covered.
        "src/ui/field/controller.ts",
        "src/ui/field/renderer.ts",
      ],
      thresholds: {
        statements: 95,
        branches: 80,
        functions: 90,
        lines: 95,
      },
    },
  },
});
