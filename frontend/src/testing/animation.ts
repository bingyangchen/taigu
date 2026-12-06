import { fireEvent } from "@testing-library/react";

// React listens for the prefixed `webkitAnimationEnd` where the browser has no
// AnimationEvent but has the prefixed style, as jsdom does, and for `animationend`
// otherwise.
const ANIMATION_END_EVENT =
  !("AnimationEvent" in window) &&
  "WebkitAnimation" in document.createElement("div").style
    ? "webkitAnimationEnd"
    : "animationend";

/** Ends an element's CSS animation as the browser does, since jsdom runs none. */
export function endAnimation(element: Element): void {
  fireEvent(element, new Event(ANIMATION_END_EVENT, { bubbles: true }));
}

/** Ends every running ripple, which acts once its animation ends. */
export function endRipples(): void {
  document.querySelectorAll("[data-ripple]").forEach(endAnimation);
}
