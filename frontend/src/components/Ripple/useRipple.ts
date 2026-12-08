import { type MouseEvent, useCallback, useRef, useState } from "react";

import { REDUCED_MOTION_QUERY } from "../../utils/mediaQuery";

export interface RippleState {
  diameter: number;
  left: number;
  top: number;
}

export interface RippleProps {
  ripple: RippleState;
  onEnd: () => void;
  onCancel: () => void;
}

/**
 * A ripple from the point clicked that runs the click's action once its animation
 * ends, so the user sees the press before the screen changes. A click that arrives
 * while a ripple runs is dropped, and so is the action of a ripple whose animation is
 * cancelled. `rippleProps` is null while no ripple runs.
 */
export function useRipple(): {
  rippleProps: RippleProps | null;
  startRipple: (_e: MouseEvent<HTMLElement>, _action: () => void) => void;
} {
  const [ripple, setRipple] = useState<RippleState | null>(null);
  const pendingActionRef = useRef<(() => void) | null>(null);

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
    pendingActionRef.current = action;
    setRipple({ diameter, left: originX - diameter / 2, top: originY - diameter / 2 });
  };

  const clearRipple = useCallback((): (() => void) | null => {
    const action = pendingActionRef.current;
    pendingActionRef.current = null;
    setRipple(null);
    return action;
  }, []);

  const endRipple = useCallback((): void => {
    clearRipple()?.();
  }, [clearRipple]);

  const cancelRipple = useCallback((): void => {
    clearRipple();
  }, [clearRipple]);

  return {
    rippleProps: ripple && { ripple, onEnd: endRipple, onCancel: cancelRipple },
    startRipple,
  };
}
