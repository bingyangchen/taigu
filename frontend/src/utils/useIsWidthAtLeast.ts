import { type RefObject, useLayoutEffect, useState } from "react";

function getRootFontSize(): number {
  return Number.parseFloat(window.getComputedStyle(document.documentElement).fontSize);
}

function getContentWidth(element: HTMLElement): number {
  const style = window.getComputedStyle(element);
  return (
    element.clientWidth -
    Number.parseFloat(style.paddingLeft) -
    Number.parseFloat(style.paddingRight)
  );
}

/**
 * Whether the element's content box is at least `minWidthRem` wide. In rem, so text
 * that the user enlarged leaves less room, as a container query in rem would.
 */
export function useIsWidthAtLeast(
  elementRef: RefObject<HTMLElement | null>,
  minWidthRem: number,
): boolean {
  const [isWidthAtLeast, setIsWidthAtLeast] = useState(false);
  useLayoutEffect(() => {
    const element = elementRef.current;
    if (!element) return;
    const update = (contentWidth: number): void =>
      setIsWidthAtLeast(contentWidth >= minWidthRem * getRootFontSize());

    // Measured before the first paint, so the page does not flash the other layout.
    update(getContentWidth(element));
    const observer = new ResizeObserver(([entry]) => update(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, [elementRef, minWidthRem]);
  return isWidthAtLeast;
}
