/**
 * Ends every running ripple as the browser does when its animation ends, since jsdom
 * runs no CSS animation. jsdom has no AnimationEvent, so React listens for the
 * prefixed `webkitAnimationEnd` there instead of `animationend`.
 */
export function endRipples(): void {
  document.querySelectorAll("[data-ripple]").forEach((ripple) => {
    ripple.dispatchEvent(new Event("webkitAnimationEnd", { bubbles: true }));
  });
}
