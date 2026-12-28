import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      // `server-only` throws outside a React Server environment; tests run server modules directly.
      "server-only": path.resolve(import.meta.dirname, "test/server-only-stub.ts"),
      "@/fixtures": path.resolve(import.meta.dirname, "../../fixtures"),
      "@/components/chartpatch": path.resolve(import.meta.dirname, "../../registry/chartpatch"),
      "@": import.meta.dirname,
    },
  },
  test: { exclude: ["e2e/**", "node_modules/**", ".next/**"] },
});
