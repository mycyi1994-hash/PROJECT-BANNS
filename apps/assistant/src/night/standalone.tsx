import { createRoot } from "react-dom/client";
import "../styles.css";
import NightWatch from "./NightWatch";
import { setLang } from "../i18n";
if (!navigator.language.toLowerCase().startsWith("en")) setLang("ko");
createRoot(document.getElementById("root")!).render(
  <div className="device">
    <NightWatch />
  </div>,
);
