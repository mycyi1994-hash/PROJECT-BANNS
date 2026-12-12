import { t } from "./i18n";

/** Copies text and reports whether it really reached the clipboard. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* blocked here (an embedded frame, no permission): try the older way */
  }
  try {
    const el = document.createElement("textarea");
    el.value = text;
    el.readOnly = true;
    el.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand("copy");
    el.remove();
    return ok;
  } catch {
    return false;
  }
}

/** Copy, then say what happened: the toast never claims a copy that did not happen. */
export function copyAnd(text: string, toast: (text: string) => void, done = t("복사했어요", "Copied")) {
  void copyText(text).then((ok) => toast(ok ? done : t("복사하지 못했어요", "Could not copy")));
}
