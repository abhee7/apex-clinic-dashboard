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

/** Clickjacking defence (GitHub Pages can't send X-Frame-Options / frame-ancestors). */
function isFramed() {
  try {
    return window.top !== window.self;
  } catch {
    return true; // cross-origin parent: we are framed
  }
}

const root = document.getElementById("root")!;
if (isFramed()) {
  try {
    window.top!.location.href = window.self.location.href;
  } catch {
    /* sandboxed or cross-origin: the message below stays */
  }
  root.textContent = "";
  const msg = document.createElement("p");
  msg.style.cssText = "font:14px system-ui,sans-serif;padding:24px;color:#334155";
  msg.textContent = "For your security, the APEX clinic workspace can't be shown inside another page. Open it directly in its own browser tab.";
  root.appendChild(msg);
} else {
  createRoot(root).render(
    <StrictMode>
      <RootErrorBoundary>
        <MotionConfig reducedMotion="user">
          <App />
        </MotionConfig>
      </RootErrorBoundary>
    </StrictMode>,
  );
}
