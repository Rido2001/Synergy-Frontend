import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";
import tailwindcss from "@tailwindcss/vite";

// Suitelet-hosted single-file build: inline everything, don't split CSS,
// so gulp's post-build inliner has one JS + one CSS asset to embed.
export default defineConfig({
  plugins: [react(), tsconfigPaths(), tailwindcss()],
  build: {
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
  },
});
