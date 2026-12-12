import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./theme";
import "./viewport";
import App from "./App";
import { registerServiceWorker } from "./install";
import "./styles.css";

registerServiceWorker();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <div className="device">
      <App />
    </div>
  </StrictMode>,
);
