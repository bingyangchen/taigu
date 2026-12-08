import { fireEvent } from "@testing-library/react";

/**
 * Ends an element's CSS animation as the browser does, since jsdom runs none. React
 * listens for only one of `animationend` and the prefixed `webkitAnimationEnd`,
 * depending on what the environment supports, so the element gets both and acts once.
 */
export function endAnimation(element: Element): void {
  fireEvent(element, new Event("webkitAnimationEnd", { bubbles: true }));
  fireEvent(element, new Event("animationend", { bubbles: true }));
}

/** Starts an element's CSS animation as the browser does; see `endAnimation`. */
export function startAnimation(element: Element): void {
  fireEvent(element, new Event("webkitAnimationStart", { bubbles: true }));
  fireEvent(element, new Event("animationstart", { bubbles: true }));
}

/** Ends every running ripple, which acts once its animation ends. */
export function endRipples(): void {
  document.querySelectorAll("[data-ripple]").forEach(endAnimation);
}
