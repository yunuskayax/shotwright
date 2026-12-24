import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import TextResult from "./views/TextResult";
import Overlay from "./overlay/Overlay";
import RecorderBar, { RecFrame } from "./recorder/RecorderBar";
import { initSettings } from "./lib/settings";

initSettings();

// Capture overlays and the recorder load the same bundle with their own hash.
const hash = window.location.hash;
const page = hash.startsWith("#/overlay") ? (
  <Overlay />
) : hash.startsWith("#/recorder") ? (
  <RecorderBar />
) : hash.startsWith("#/rec-frame") ? (
  <RecFrame />
) : (
  <>
    <App />
    <TextResult />
  </>
);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>{page}</React.StrictMode>,
);
