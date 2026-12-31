import { Component, type ReactNode } from "react";
import { t } from "./i18n";

/** Everything Banns keeps on this device, except the language, the theme and the visitor's own testnet vault. */
function clearSaved() {
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith("banns.") && !/^banns\.(lang|theme|myvault|mytx)\./.test(k))
      .forEach((k) => localStorage.removeItem(k));
  } catch {
    /* nothing stored */
  }
}

/**
 * Catches a screen that failed to draw. Around one page it keeps the rest of the app usable and offers a retry;
 * around the whole app ("root") it offers a reload and a clean start. A page that fails twice gets the clean start too.
 */
export class Boundary extends Component<{ children: ReactNode; root?: boolean }, { failed: boolean; tries: number }> {
  state = { failed: false, tries: 0 };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error(error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const { root } = this.props;
    return (
      <div className={`broken${root ? " is-root" : ""}`} role="alert">
        <i className="broken-mark" aria-hidden="true" />
        <b>{t("문제가 생겼어요", "Something went wrong")}</b>
        <button className="btn-dark" onClick={() => (root ? location.reload() : this.setState((x) => ({ failed: false, tries: x.tries + 1 })))}>
          {t("다시 시도", "Try again")}
        </button>
        {/* A retry that failed again will not fix itself: offer the clean start here too. */}
        {(root || this.state.tries > 0) && (
          <button
            className="ob-link"
            onClick={() => {
              clearSaved();
              location.reload();
            }}
          >
            {t("처음부터 다시 설정", "Start over")}
          </button>
        )}
      </div>
    );
  }
}
