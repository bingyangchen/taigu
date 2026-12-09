import { RefObject, useEffect } from "react";

/**
 * Pulls the element's `scrollTop` back into its scroll range whenever the element or
 * one of the children it has on mount changes size, because WebKit on iOS can leave
 * `scrollTop` past the range while a finger is on the element.
 *
 * On the iOS 26.2 simulator's home-screen web app, dragging outside the
 * open stock suggestions of the narrow trade record editor shrank the scroll range
 * twice while the finger was down: once as the keyboard closed and the editor grew,
 * and again as `StockPicker` closed the list. `scrollTop` stayed past the range, and
 * the editor could no longer scroll. When the range shrinks to 0 in one step, WebKit
 * resets `scrollTop` itself. Remove this hook once WebKit also pulls `scrollTop` back
 * in the two-step case.
 */
export function useClampScrollTop(scrollerRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const scroller = scrollerRef.current;
    // jsdom has no ResizeObserver.
    if (!scroller || typeof ResizeObserver === "undefined") return;
    const resizeObserver = new ResizeObserver(() => {
      const maxScrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      if (scroller.scrollTop > maxScrollTop) scroller.scrollTop = maxScrollTop;
    });
    resizeObserver.observe(scroller);
    for (const child of scroller.children) resizeObserver.observe(child);
    return () => resizeObserver.disconnect();
  }, [scrollerRef]);
}
