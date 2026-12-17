import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

// Built into ../apex-clinic/admin so GitHub Pages serves it at /apex-clinic/admin/
// on the same origin as the public site (which lets the dashboard read website enquiries
// from localStorage). Relative base + HashRouter keeps it working on static hosting.
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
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
});
