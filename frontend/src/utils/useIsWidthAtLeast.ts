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
    let contentWidth = getContentWidth(element);
    const update = (): void =>
      setIsWidthAtLeast(contentWidth >= minWidthRem * getRootFontSize());

    // Measured before the first paint, so the page does not flash the other layout.
    update();

    // The user may change the browser's text size while the page is open, which moves
    // the threshold without resizing the element, so a 1rem-wide probe outside the
    // layout, whose size the hook does not read, triggers a new check when the root
    // font size changes; checked in macOS Chrome 158.
    const remProbe = document.createElement("div");
    remProbe.setAttribute("aria-hidden", "true");
    remProbe.style.cssText =
      "position:absolute;top:0;left:0;width:1rem;height:0;overflow:hidden;visibility:hidden;pointer-events:none";
    document.body.append(remProbe);
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === element) contentWidth = entry.contentRect.width;
      }
      update();
    });
    observer.observe(element);
    observer.observe(remProbe);
    return () => {
      observer.disconnect();
      remProbe.remove();
    };
  }, [elementRef, minWidthRem]);
  return isWidthAtLeast;
}
