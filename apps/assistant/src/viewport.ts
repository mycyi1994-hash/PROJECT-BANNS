/* Where the keyboard covers the page instead of resizing it (iOS), keep the app inside what is still visible. */
const vv = window.visualViewport;
if (vv) {
  const root = document.documentElement;
  const sync = () => {
    const open = window.innerHeight - vv.height > 120;
    root.classList.toggle("kb", open);
    if (!open) return;
    root.style.setProperty("--vvh", `${Math.round(vv.height)}px`);
    if (window.scrollY) window.scrollTo(0, 0);
  };
  vv.addEventListener("resize", sync);
  vv.addEventListener("scroll", sync);
}

export {};
