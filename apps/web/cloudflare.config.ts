import { bindings, defineConfig, defineWorker } from "cf/config";

const localAuthCheck = process.env.BUILDMAP_LOCAL_AUTH_CHECK === "1";
const localAuthEnvironment = () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publicKey || !publicKey.startsWith("sb_publishable_")) {
    throw new Error("Local anonymous auth check requires the Supabase public URL and publishable key.");
  }
  return {
    NEXT_PUBLIC_SUPABASE_URL: bindings.text(url),
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: bindings.text(publicKey),
  };
};

export default defineConfig({
  worker: defineWorker({
    name: localAuthCheck ? "buildmap-local-auth-check" : "buildmap-preview",
    entrypoint: localAuthCheck ? "./cloudflare-local-auth-check.ts" : "./cloudflare-preview.ts",
    compatibilityDate: "2026-12-29",
    assets: {
      htmlHandling: "auto-trailing-slash",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/", "!/index.html", "!/__buildmap-static-home.css", "!/_next/static/*", "!/*/_next/static/*"],
    },
    env: {
      ASSETS: bindings.assets(),
      ...(localAuthCheck ? localAuthEnvironment() : {}),
    },
  }),
});
