import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

/**
 * Content-Security-Policy for the built app, as a <meta> tag (GitHub Pages can't send headers).
 * The only remote origin is the Supabase project (REST, Auth, Storage, Edge Functions over https and
 * Realtime over wss). Without a valid VITE_SUPABASE_URL the policy stays valid but allows only 'self'
 * (the app then shows its "setup required" screen anyway). frame-ancestors is ignored in <meta>,
 * so main.tsx also refuses to render inside a frame.
 */
function cspPlugin(supabaseUrl: string): Plugin {
  let remote = "";
  try {
    const u = new URL(supabaseUrl.trim());
    if (u.protocol === "https:" && u.host) remote = ` https://${u.host} wss://${u.host}`;
  } catch {
    /* empty or invalid: 'self' only */
  }
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self'${remote}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
  return {
    name: "apex-csp",
    apply: "build", // the dev server needs inline scripts and its own websocket
    transformIndexHtml: {
      order: "pre",
      handler: (html) =>
        html.replace(
          "<meta charset=\"UTF-8\" />",
          `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`,
        ),
    },
  };
}

// Built into ../apex-clinic/admin so GitHub Pages serves it at /apex-clinic/admin/.
// Relative base + HashRouter keep it working on static hosting. All data lives in Supabase.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  return {
    base: "./",
    plugins: [react(), tailwindcss(), cspPlugin(env.VITE_SUPABASE_URL ?? "")],
    resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
    build: {
      outDir: "../apex-clinic/admin",
      emptyOutDir: true,
      chunkSizeWarningLimit: 500,
      rollupOptions: {
        output: {
          // Stable vendor chunks cache well across deploys. The "c-" prefix guarantees no file
          // starts with "_" (GitHub Pages/Jekyll would drop it; .nojekyll at the repo root also guards this).
          chunkFileNames: "assets/c-[name]-[hash].js",
          manualChunks: {
            react: ["react", "react-dom", "react-router-dom"],
            motion: ["framer-motion"],
            charts: ["recharts"],
            forms: ["react-hook-form", "zod", "@hookform/resolvers"],
            data: ["@supabase/supabase-js", "@tanstack/react-query"],
            icons: ["lucide-react"],
          },
        },
      },
    },
    server: { port: 5173 },
  };
});
