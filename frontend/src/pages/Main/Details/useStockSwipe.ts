import { type DOMAttributes, type TouchEvent, useRef, useState } from "react";

import { DRAG_MIN_DISTANCE } from "../../../utils/touch";
import type { StockSwitching, SwitchDirection } from "./useStockSwitching";

export type SwipeHandlers = Pick<
  DOMAttributes<HTMLElement>,
  | "onTouchStartCapture"
  | "onTouchMoveCapture"
  | "onTouchEndCapture"
  | "onTouchCancelCapture"
>;

interface Swipe {
  startX: number;
  startY: number;
  axis: "horizontal" | "vertical" | null;
  direction: SwitchDirection | null;
}

const SWITCHING_THRESHOLD = 85;

/** Follows the horizontal swipes that switch stocks (STOCK-R16). */
export function useStockSwipe(switching: StockSwitching | null): {
  /** Undefined at the URL that comes from no list. */
  swipeHandlers: SwipeHandlers | undefined;

  /** Where lifting the finger now would switch to. */
  pendingDirection: SwitchDirection | null;
} {
  const [pendingDirection, setPendingDirection] = useState<SwitchDirection | null>(
    null,
  );

  // The swipe that the fingers on the screen are making, or null while they make none.
  // In a ref, so that only a change of direction renders the page again.
  const swipeRef = useRef<Swipe | null>(null);

  if (!switching) return { swipeHandlers: undefined, pendingDirection: null };

  const handleTouchStart = (event: TouchEvent<HTMLElement>): void => {
    const { clientX: startX, clientY: startY } = event.touches[0];
    if (event.touches.length === 1) {
      swipeRef.current = isOnChart(event.target)
        ? null
        : { startX, startY, axis: null, direction: null };
    } else if (swipeRef.current) {
      Object.assign(swipeRef.current, { startX, startY });
    }
  };

  const handleTouchMove = (event: TouchEvent<HTMLElement>): void => {
    const swipe = swipeRef.current;
    if (!swipe) return;
    const touch = event.changedTouches[0];
    const diffX = touch.clientX - swipe.startX;
    const diffY = touch.clientY - swipe.startY;
    if (swipe.axis === null) {
      if (Math.abs(diffY) > DRAG_MIN_DISTANCE) swipe.axis = "vertical";
      else if (Math.abs(diffX) > DRAG_MIN_DISTANCE) swipe.axis = "horizontal";
      return;
    }
    if (swipe.axis === "vertical") return;

    let direction: SwitchDirection | null = null;
    if (diffX <= -SWITCHING_THRESHOLD) direction = "next";
    else if (diffX >= SWITCHING_THRESHOLD) direction = "previous";
    if (direction && !switching.canSwitch[direction]) direction = null;
    swipe.direction = direction;
    setPendingDirection(direction);
  };

  const endSwipe = (): void => {
    swipeRef.current = null;
    setPendingDirection(null);
  };

  const handleTouchEnd = (): void => {
    const direction = swipeRef.current?.direction;
    endSwipe();
    if (direction) switching.switchStock(direction);
  };

  return {
    swipeHandlers: {
      onTouchStartCapture: handleTouchStart,
      onTouchMoveCapture: handleTouchMove,
      onTouchEndCapture: handleTouchEnd,
      onTouchCancelCapture: endSwipe,
    },
    pendingDirection,
  };
}

/**
 * STOCK-R16: a swipe on a rendered chart, including the placeholder drawn while closes
 * load, moves its tooltip instead. Empty states and the loading skeleton render no
 * chart and still switch.
 */
function isOnChart(target: EventTarget): boolean {
  return target instanceof Element && target.closest(".echarts-for-react") !== null;
}
