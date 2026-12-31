import { useEffect, useRef } from "react";

/* The phone's back button (or the back swipe) closes whatever is on top: a sheet, the menu, a
   sub-page. Each open layer registers here, and the browser history is kept exactly as deep as
   the number of open layers, so "back" on the first screen still leaves the app as usual. */

type Entry = { onBack: () => void };
const entries: Entry[] = [];
let traversing = false;
let queued = false;
let enabled = typeof window !== "undefined" && typeof history !== "undefined";
let unstick = 0;

function depthNow(): number {
  try {
    const d = (history.state as { bd?: unknown } | null)?.bd;
    return typeof d === "number" ? d : 0;
  } catch {
    return 0;
  }
}

function reconcile() {
  queued = false;
  if (!enabled || traversing) return;
  const have = depthNow();
  const want = entries.length;
  try {
    if (want > have) {
      for (let d = have + 1; d <= want; d++) history.pushState({ bd: d }, "");
    } else if (want < have) {
      traversing = true;
      history.go(want - have);
      // If the browser never reports the move, do not stay locked.
      window.clearTimeout(unstick);
      unstick = window.setTimeout(() => {
        traversing = false;
        schedule();
      }, 600);
    }
  } catch {
    enabled = false; // history is not available here (some embedded frames)
  }
}

function schedule() {
  if (queued) return;
  queued = true;
  queueMicrotask(reconcile);
}

if (enabled) {
  window.addEventListener("popstate", () => {
    if (traversing) {
      traversing = false;
      window.clearTimeout(unstick);
      schedule();
      return;
    }
    const have = depthNow();
    while (entries.length > have) entries.pop()!.onBack();
    schedule();
  });
}

function drop(e: Entry) {
  const i = entries.indexOf(e);
  if (i >= 0) entries.splice(i, 1);
}

/** Registers `n` steps of "back" for this component. Each one calls `onBack` once. */
export function useBackDepth(n: number, onBack: () => void) {
  const fn = useRef(onBack);
  fn.current = onBack;
  const mine = useRef<Entry[]>([]);
  useEffect(() => {
    const list = mine.current;
    while (list.length < n) {
      const e: Entry = { onBack: () => fn.current() };
      list.push(e);
      entries.push(e);
    }
    while (list.length > n) drop(list.pop()!);
    schedule();
  }, [n]);
  useEffect(
    () => () => {
      mine.current.forEach(drop);
      mine.current = [];
      schedule();
    },
    [],
  );
}

/** While `active`, the back button calls `onBack` instead of leaving. */
export function useBack(active: boolean, onBack: () => void) {
  useBackDepth(active ? 1 : 0, onBack);
}
