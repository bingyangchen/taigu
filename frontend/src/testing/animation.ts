import { fireEvent } from "@testing-library/react";

// React listens for `animationend` where the browser has AnimationEvent, and for the
// prefixed `webkitAnimationEnd` where it has only the prefixed style, as jsdom does.
const ANIMATION_END_EVENT =
  "AnimationEvent" in window ? "animationend" : "webkitAnimationEnd";

/** Ends an element's CSS animation as the browser does, since jsdom runs none. */
export function endAnimation(element: Element): void {
  fireEvent(element, new Event(ANIMATION_END_EVENT, { bubbles: true }));
}

/** Ends every running ripple, which acts once its animation ends. */
export function endRipples(): void {
  document.querySelectorAll("[data-ripple]").forEach(endAnimation);
}
