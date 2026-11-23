import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { MotionConfig } from "framer-motion";
import "@fontsource-variable/inter";
import "@fontsource-variable/fraunces";
import "./index.css";
import App from "./App";
import { RootErrorBoundary } from "./components/layout/RootErrorBoundary";

// After a redeploy the old hashed chunks are gone; an open tab that lazy-loads one would 404.
// Vite fires this event in that case: reload once to pick up the new build.
window.addEventListener("vite:preloadError", (e) => {
  e.preventDefault();
  try {
    if (sessionStorage.getItem("apex.crm.chunkReload") === "1") return;
    sessionStorage.setItem("apex.crm.chunkReload", "1");
  } catch {
    /* ignore */
  }
  location.reload();
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RootErrorBoundary>
      <MotionConfig reducedMotion="user">
        <App />
      </MotionConfig>
    </RootErrorBoundary>
  </StrictMode>,
);
