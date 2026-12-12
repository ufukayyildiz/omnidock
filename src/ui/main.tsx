import React from "react";
import { createRoot } from "react-dom/client";
const BridgeApp = React.lazy(() => import("../conversions/client/BridgeApp"));
import { App } from "./App";
import "./styles.css";

const root = document.getElementById("root");

if (!root) {
  throw new Error("Root element not found");
}

createRoot(root).render(
  <React.StrictMode>
    <React.Suspense fallback={<div>Loading workspace…</div>}>{document.querySelector('meta[name="omnidock-bridge"]') ? <BridgeApp /> : <App />}</React.Suspense>
  </React.StrictMode>
);
