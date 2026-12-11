import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";

import { App } from "@/App";
import { installVertaxDesktopBridge } from "@/lib/desktop-bridge";
import "@/globals.css";

installVertaxDesktopBridge();

/** Tell the Tauri shell the SPA has painted so splash can hand off. */
function AppReadyBeacon() {
  useEffect(() => {
    let cancelled = false;
    const id = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (cancelled) return;
        document.documentElement.setAttribute("data-vertax-ui-ready", "1");
      });
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(id);
    };
  }, []);
  return null;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <AppReadyBeacon />
      <App />
    </BrowserRouter>
  </StrictMode>,
);
