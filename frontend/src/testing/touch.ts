import { fireEvent } from "@testing-library/react";

/** A point on the screen, `[clientX, clientY]`. */
export type ScreenPoint = [number, number];

/**
 * The init of a touch event whose one finger is at `point`, for `fireEvent.touchStart`,
 * `touchMove` or `touchEnd` where a test needs its own sequence, such as a pause
 * between them.
 */
export function makeTouchInit([clientX, clientY]: ScreenPoint) {
  const touches = [{ clientX, clientY }];
  return { touches, changedTouches: touches, targetTouches: touches };
}

/**
 * A finger that touches `element` at `from` and drags to `to`, and stays down. Each
 * event carries the touch in `touches`, `changedTouches` and `targetTouches`, as a
 * browser's does. To lift the finger, fire `touchEnd` after it.
 */
export function dragByTouch(
  element: Element,
  from: ScreenPoint,
  to: ScreenPoint,
): void {
  fireEvent.touchStart(element, makeTouchInit(from));
  fireEvent.touchMove(element, makeTouchInit(to));
}
