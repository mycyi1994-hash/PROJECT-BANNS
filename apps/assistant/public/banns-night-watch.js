// Drop-in launch button for NanoTradingClub. Only a source label travels with the link.
(() => {
  const src = document.currentScript?.src;
  if (!src || customElements.get("banns-night-watch")) return;
  const base = new URL(".", src);
  customElements.define(
    "banns-night-watch",
    class extends HTMLElement {
      connectedCallback() {
        if (this.shadowRoot) return;
        const shadow = this.attachShadow({ mode: "open" });
        const ko = (this.lang || document.documentElement.lang || navigator.language).startsWith("ko");
        const dest = new URL("./?view=watch&ref=nano", base);
        if (this.hasAttribute("server")) dest.searchParams.set("server", "1");
        const link = document.createElement("a");
        link.href = dest.href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.style.cssText =
          "display:inline-flex;gap:10px;align-items:center;padding:13px 17px;background:#161e30;color:#fff;font:600 14px system-ui;border-radius:13px;text-decoration:none";
        const mark = document.createElement("span");
        mark.textContent = "◆";
        mark.style.color = "#fcd535";
        link.append(
          mark,
          document.createTextNode("Banns · Night Watch"),
          document.createTextNode(
            this.hasAttribute("server") ? (ko ? "열기 ↗" : "Open ↗") : ko ? "체험 ↗" : "Demo ↗",
          ),
        );
        shadow.append(link);
      }
    },
  );
})();
