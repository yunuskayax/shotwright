import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import Overlay from "./overlay/Overlay";
import { initSettings } from "./lib/settings";

initSettings();

// Capture overlays load the same bundle with a `#/overlay?m=<monitor>` hash.
const isOverlay = window.location.hash.startsWith("#/overlay");

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>{isOverlay ? <Overlay /> : <App />}</React.StrictMode>,
);
