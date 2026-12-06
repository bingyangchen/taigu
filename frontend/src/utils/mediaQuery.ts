import { useCallback, useSyncExternalStore } from "react";

import { type Breakpoint, BREAKPOINTS, NARROW_LAYOUT_SIZE } from "../styles/tokens";

// Built from the same values as the `ds.down()`, `ds.up()` and `ds.narrow-layout` Sass
// mixins, so TypeScript and the stylesheets switch at the same pixel.
export function makeWidthBelowQuery(breakpoint: Breakpoint): string {
  return `(width < ${BREAKPOINTS[breakpoint]}px)`;
}

export function makeWidthAtLeastQuery(breakpoint: Breakpoint): string {
  return `(width >= ${BREAKPOINTS[breakpoint]}px)`;
}

export const NARROW_LAYOUT_QUERY = `(width < ${NARROW_LAYOUT_SIZE.width}px), (height < ${NARROW_LAYOUT_SIZE.height}px)`;

/** The narrow layout on a screen shorter than `height`, which is above the narrow-layout height. */
export function makeNarrowLayoutHeightBelowQuery(height: number): string {
  return `(width < ${NARROW_LAYOUT_SIZE.width}px) and (height < ${height}px), (height < ${NARROW_LAYOUT_SIZE.height}px)`;
}

export const CAN_HOVER_QUERY = "(hover: hover)";

export const PWA_QUERY = "(display-mode: standalone)";

export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/** Reads false while src/prerender.tsx renders a page in Node, which has no window. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void): (() => void) => {
      const mediaQueryList = window.matchMedia(query);
      mediaQueryList.addEventListener("change", onChange);
      return () => mediaQueryList.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}

export function useIsNarrowLayout(): boolean {
  return useMediaQuery(NARROW_LAYOUT_QUERY);
}

export function useIsPWA(): boolean {
  return useMediaQuery(PWA_QUERY);
}

/** A new tab in the PWA would leave Taigu for the browser (PUB-R3). */
export function useLegalPageLinkTarget(): "_self" | "_blank" {
  return useIsPWA() ? "_self" : "_blank";
}
