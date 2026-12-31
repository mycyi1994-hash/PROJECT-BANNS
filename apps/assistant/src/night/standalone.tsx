import { createRoot } from "react-dom/client";
import "../styles.css";
import "../product.css";
import "../desk/desk.css";
import "../desk/floor/office.css";
import "../desk/floor/workspace.css";
import "../desk/floor/frame.css";
import "../desk/trading.css";
import "../desk/floor/press.css";
import "../desk/secondary.css";
import "../desk/teamHome.css";
import "../desk/deskFinish.css";
import "../desk/marketHome.css";
import "../desk/entry.css";
import "../viewport";
import "../theme";
import App from "../App";
import { Boundary } from "../Boundary";

createRoot(document.getElementById("root")!).render(
  <div className="device">
    <Boundary root>
      <App />
    </Boundary>
  </div>,
);
