import { defineConfig } from "vitest/config";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { VitePWA } from "vite-plugin-pwa";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf-8"));

// VITE_BASE is "/" locally and "/<repo>/" on GitHub Pages (set by the deploy workflow).
const base = process.env.VITE_BASE ?? "/";

export default defineConfig({
  base,
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    svelte(),
    VitePWA({
      registerType: "prompt",
      injectRegister: false,
      includeAssets: ["icons/favicon.svg", "icons/apple-touch-icon.png"],
      manifest: {
        name: "Übe-Hub",
        short_name: "Übe-Hub",
        description: "Persönliche Trompeten-Übe-App",
        lang: "de",
        display: "standalone",
        orientation: "any",
        background_color: "#f6f5f2",
        theme_color: "#1f3a5f",
        start_url: base,
        scope: base,
        icons: [
          { src: "icons/pwa-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/pwa-512.png", sizes: "512x512", type: "image/png" },
          { src: "icons/pwa-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,woff2,wasm,mjs}", "pdfjs/standard_fonts/*", "pdfjs/iccs/*"],
        // CJK character maps are big and rarely needed: cache them on first use instead
        globIgnores: ["pdfjs/cmaps/**"],
        runtimeCaching: [{ urlPattern: /\/pdfjs\/cmaps\//, handler: "CacheFirst", options: { cacheName: "pdfjs-cmaps" } }],
        navigateFallback: "index.html",
        cleanupOutdatedCaches: true,
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
      },
    }),
  ],
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "src/**/*.test.ts"],
  },
});
