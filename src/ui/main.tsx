import { demoExitPath, isDemoMode } from "./workspace-context";
import React from "react";
import { createRoot } from "react-dom/client";
const BridgeApp = React.lazy(() => import("../conversions/client/BridgeApp"));
import { App } from "./App";
import "./styles.css";

const root = document.getElementById("root");

if (!root) {
  throw new Error("Root element not found");
}

if (isDemoMode) document.title = 'OmniDock · Public demo';
const workspace = <React.Suspense fallback={<div>Loading workspace…</div>}>{document.querySelector('meta[name="omnidock-bridge"]') ? <BridgeApp /> : <App />}</React.Suspense>;

createRoot(root).render(
  <React.StrictMode>
    {isDemoMode ? <div className="demo-root"><aside className="demo-banner" aria-label="Public demonstration"><div><strong>PUBLIC DEMO</strong><span>Fictional data · Read-only · No email or events are sent</span></div><a href={demoExitPath} target="_top">About OmniDock ↗</a></aside>{workspace}</div> : workspace}
  </React.StrictMode>
);
