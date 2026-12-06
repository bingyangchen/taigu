import { type MouseEvent, useEffect, useRef, useState } from "react";

import { DURATIONS } from "../../styles/tokens";
import { REDUCED_MOTION_QUERY } from "../../utils/mediaQuery";

export interface RippleState {
  diameter: number;
  left: number;
  top: number;
}

/**
 * A ripple from the point clicked that runs the click's action once its
 * `--duration-base` animation ends, so the user sees the press before the screen
 * changes. A click that arrives while a ripple runs is dropped.
 */
export function useRipple(): {
  ripple: RippleState | null;
  startRipple: (_e: MouseEvent<HTMLElement>, _action: () => void) => void;
} {
  const [ripple, setRipple] = useState<RippleState | null>(null);
  const pendingActionRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (pendingActionRef.current) clearTimeout(pendingActionRef.current);
    },
    [],
  );

  const startRipple = (e: MouseEvent<HTMLElement>, action: () => void): void => {
    if (pendingActionRef.current) return;

    // With reduced motion, the press shows no ripple and acts at once.
    if (window.matchMedia(REDUCED_MOTION_QUERY).matches) {
      action();
      return;
    }

    const target = e.currentTarget;
    const diameter = Math.max(target.clientWidth, target.clientHeight);
    const targetRect = target.getBoundingClientRect();

    // A click from Enter or Space has no pointer position, so its ripple starts at
    // the center.
    const isFromKeyboard = e.detail === 0;
    const originX = isFromKeyboard ? targetRect.width / 2 : e.clientX - targetRect.left;
    const originY = isFromKeyboard ? targetRect.height / 2 : e.clientY - targetRect.top;
    setRipple({ diameter, left: originX - diameter / 2, top: originY - diameter / 2 });
    pendingActionRef.current = setTimeout(() => {
      pendingActionRef.current = null;
      setRipple(null);
      action();
    }, DURATIONS.base);
  };

  return { ripple, startRipple };
}
