import { copyFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/** GitHub Pages serves 404.html for unknown paths, so a copy of the app there makes deep links work. */
const pagesFallback: Plugin = {
  name: "pages-fallback",
  apply: "build",
  closeBundle: () => copyFileSync("dist/index.html", "dist/404.html"),
};

export default defineConfig({
  // On GitHub Pages the app lives under /<repository>/.
  base: process.env.BASE_PATH || "/",
  plugins: [react(), pagesFallback],
  server: { port: 5173 },
});
