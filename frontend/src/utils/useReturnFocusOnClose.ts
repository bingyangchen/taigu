import { useCallback, useState } from "react";

const CLIPPING_OVERFLOWS = new Set(["auto", "scroll", "hidden", "clip"]);

/** Whether part of the element shows in the window and in every ancestor that clips it. */
function isPartlyVisible(element: HTMLElement): boolean {
  let { top, bottom } = element.getBoundingClientRect();
  for (
    let ancestor = element.parentElement;
    ancestor;
    ancestor = ancestor.parentElement
  ) {
    if (!CLIPPING_OVERFLOWS.has(getComputedStyle(ancestor).overflowY)) continue;
    const ancestorRect = ancestor.getBoundingClientRect();
    top = Math.max(top, ancestorRect.top);
    bottom = Math.min(bottom, ancestorRect.bottom);
  }
  return bottom > top && bottom > 0 && top < window.innerHeight;
}

/**
 * Radix returns focus only to a `Dialog.Trigger`, and Taigu's dialogs open from state
 * instead, so without this focus falls to the page body when one closes. Call it in a
 * component that mounts when the dialog opens, and pass the result as
 * `Dialog.Content`'s `onCloseAutoFocus`: it returns focus to the element that had
 * focus when the dialog mounted.
 */
export function useReturnFocusOnClose(): (event: Event) => void {
  // Read on the first render, before a field with `autoFocus` inside the dialog takes
  // focus.
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement ? document.activeElement : null,
  );
  return useCallback(
    (event: Event) => {
      event.preventDefault();
      if (!opener?.isConnected) return;
      // Safari on the iOS 26.2 simulator scrolled the page to an element taller than
      // the screen when it took focus, which would move the list behind the
      // dialog. An opener out of sight, as a list row that an edit moved out of its
      // list's scrolled area, still scrolls into view, so that a keyboard user sees
      // where focus is (ui-guidelines.md「焦點位置清楚可見」).
      opener.focus({ preventScroll: isPartlyVisible(opener) });
    },
    [opener],
  );
}
