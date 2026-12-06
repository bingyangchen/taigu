import { fireEvent } from "@testing-library/react";

/**
 * Ends an element's CSS animation as the browser does, since jsdom runs none. React
 * listens for the prefixed `webkitAnimationEnd` in jsdom and for `animationend` in a
 * browser, and for only one of them, so the element gets both and acts once.
 */
export function endAnimation(element: Element): void {
  fireEvent(element, new Event("webkitAnimationEnd", { bubbles: true }));
  fireEvent(element, new Event("animationend", { bubbles: true }));
}

/** Ends every running ripple, which acts once its animation ends. */
export function endRipples(): void {
  document.querySelectorAll("[data-ripple]").forEach(endAnimation);
}
