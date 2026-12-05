import { RefObject, useEffect } from "react";

/**
 * Pulls the element's `scrollTop` back into its scroll range whenever the element or
 * one of the children it has on mount changes size, because WebKit on iOS can leave
 * `scrollTop` past the range while a finger is on the element (see architecture.md).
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
