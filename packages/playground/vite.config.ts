// Author: Mugdha Vairagade
import { defineConfig } from "vite";

export default defineConfig({
  // Relative asset URLs so dist/ can be served from any folder.
  base: "./",
  oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
  resolve: {
    // Pill and Panel are imported from packages/extension/src; they must share the
    // playground's Preact instance (hooks break with two copies).
    dedupe: ["preact"],
  },
  build: { outDir: "dist", emptyOutDir: true },
});
