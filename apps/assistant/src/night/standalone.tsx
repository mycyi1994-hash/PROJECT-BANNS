import { createRoot } from "react-dom/client";
import "../styles.css";
import "../viewport";
import App from "../App";
import { Boundary } from "../Boundary";

createRoot(document.getElementById("root")!).render(
  <div className="device">
    <Boundary root>
      <App />
    </Boundary>
  </div>,
);
