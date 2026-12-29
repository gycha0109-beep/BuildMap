import { bindings, defineConfig, defineWorker } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: "buildmap-preview",
    entrypoint: "./cloudflare-preview.ts",
    compatibilityDate: "2026-12-29",
    assets: {
      htmlHandling: "auto-trailing-slash",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/", "!/index.html", "!/__buildmap-static-home.css", "!/_next/static/*", "!/*/_next/static/*"],
    },
    env: {
      ASSETS: bindings.assets(),
    },
  }),
});

