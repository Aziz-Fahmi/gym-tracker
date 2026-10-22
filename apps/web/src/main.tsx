import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";
import { registerWorkoutServiceWorker } from "./lib/workoutNotification";
import { getTheme } from "./lib/theme";
import { ErrorBoundary } from "./components/ErrorBoundary";

// `getTheme()` only reads the stored preference — nothing ever applied it to
// the DOM on load, so picking "Light" in Settings worked until the next full
// reload (new tab, PWA relaunch, etc.), at which point `<html>` had no
// `.light` class and every page rendered dark regardless of the saved
// preference. Applying it here, before React even mounts, fixes that and
// avoids a flash of the wrong theme on first paint.
document.documentElement.classList.toggle("light", getTheme() === "light");

if ("serviceWorker" in navigator) {
  registerWorkoutServiceWorker();
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
