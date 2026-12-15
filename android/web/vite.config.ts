import { resolve } from "node:path";
import { defineConfig, loadEnv } from "vite";

const root = resolve(import.meta.dirname, "../..");

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, root, "");
  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    throw new Error(
      "SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are required to build the Android app.",
    );
  }
  if (!key.startsWith("sb_publishable_")) {
    throw new Error("SUPABASE_PUBLISHABLE_KEY must be a publishable key.");
  }
  const parsedUrl = new URL(url);
  if (parsedUrl.protocol !== "https:" || parsedUrl.origin !== url) {
    throw new Error(
      "SUPABASE_URL must be an HTTPS origin without a trailing slash.",
    );
  }

  return {
    root: import.meta.dirname,
    publicDir: resolve(root, "public"),
    base: "/",
    define: {
      __SUPABASE_URL__: JSON.stringify(url),
      __SUPABASE_KEY__: JSON.stringify(key),
    },
    resolve: {
      alias: [
        {
          find: "next/image",
          replacement: resolve(import.meta.dirname, "image.tsx"),
        },
        {
          find: "../auth-actions",
          replacement: resolve(import.meta.dirname, "auth-actions.ts"),
        },
        { find: "@", replacement: resolve(root, "src") },
      ],
    },
    build: {
      outDir: resolve(root, "android/app/src/main/assets"),
      emptyOutDir: true,
    },
  };
});
