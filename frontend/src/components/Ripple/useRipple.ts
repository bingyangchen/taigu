import {
  type AnimationEvent,
  type MouseEvent,
  type TouchEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { REDUCED_MOTION_QUERY } from "../../utils/mediaQuery";
import { PRESS_FEEDBACK_DELAY } from "../../utils/touch";

export interface RippleState {
  diameter: number;
  left: number;
  top: number;
  /** In ms. A ripple without one runs as long as the stylesheet says. */
  duration?: number;
  /**
   * How far, from 0 to 1, a press ripple had grown when a click took it over. The
   * ripple grows the rest of the way as fast as a click's own ripple would.
   */
  takenOverAt?: number;
}

export interface RippleProps {
  ripple: RippleState;
  onStart: (_e: AnimationEvent) => void;
  onEnd: () => void;
  onCancel: () => void;
}

/** A ripple from the point given that covers the target's longer side. */
function rippleFrom(
  target: HTMLElement,
  clientX: number,
  clientY: number,
): RippleState {
  const diameter = Math.max(target.clientWidth, target.clientHeight);
  const targetRect = target.getBoundingClientRect();
  return {
    diameter,
    left: clientX - targetRect.left - diameter / 2,
    top: clientY - targetRect.top - diameter / 2,
  };
}

/**
 * A ripple from the point given that reaches the target's farthest corner just as its
 * animation ends, so the target looks filled at that moment.
 */
function fillingRippleFrom(
  target: HTMLElement,
  clientX: number,
  clientY: number,
  duration: number,
): RippleState {
  const targetRect = target.getBoundingClientRect();
  const x = clientX - targetRect.left;
  const y = clientY - targetRect.top;
  const farthestCorner = Math.hypot(
    Math.max(x, targetRect.width - x),
    Math.max(y, targetRect.height - y),
  );
  // The animation scales the ripple to twice its size, so a ripple as wide as the
  // distance to the farthest corner ends with that distance as its radius.
  return {
    diameter: farthestCorner,
    left: x - farthestCorner / 2,
    top: y - farthestCorner / 2,
    duration,
  };
}

/**
 * A ripple from the point clicked that runs the click's action once its animation
 * ends, so the user sees the press before the screen changes. A click that arrives
 * while a ripple runs is dropped, and so is the action of a ripple whose animation is
 * cancelled. `rippleProps` is null while no ripple runs.
 *
 * A control that also acts on a long press calls `pressRipple` on touchstart with the
 * time the long press takes. If the finger is still down after `PRESS_FEEDBACK_DELAY`,
 * a ripple starts that fills the control just as the long press acts. A click before
 * then gets its own ripple, as on any other control. A click after then takes over
 * the press ripple instead of starting a second one, and the ripple finishes as fast
 * as a click's would; if the ripple has already ended, the click acts at once.
 * `releasePress` goes on touchend: a touch that the browser sends no click for, such
 * as a tap that stops a scroll, then shows no ripple. `cancelPress` drops a touch that
 * turned into a scroll or a long press, or that the browser cancelled.
 */
export function useRipple(): {
  rippleProps: RippleProps | null;
  startRipple: (_e: MouseEvent<HTMLElement>, _action: () => void) => void;
  pressRipple: (_e: TouchEvent<HTMLElement>, _fillsAt: number) => void;
  releasePress: () => void;
  cancelPress: () => void;
} {
  const [ripple, setRipple] = useState<RippleState | null>(null);
  const pendingActionRef = useRef<(() => void) | null>(null);
  const pressTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hasPressedRef = useRef(false);
  const pressedAtRef = useRef(0);

  useEffect(() => () => clearTimeout(pressTimerRef.current), []);

  const pressRipple = (e: TouchEvent<HTMLElement>, fillsAt: number): void => {
    if (ripple || window.matchMedia(REDUCED_MOTION_QUERY).matches) return;
    hasPressedRef.current = false;
    clearTimeout(pressTimerRef.current);
    const target = e.currentTarget;
    const { clientX, clientY } = e.touches[0];
    pressTimerRef.current = setTimeout(() => {
      pressTimerRef.current = undefined;
      hasPressedRef.current = true;
      // The ripple's animationstart corrects this once the animation runs.
      pressedAtRef.current = performance.now();
      setRipple(
        fillingRippleFrom(target, clientX, clientY, fillsAt - PRESS_FEEDBACK_DELAY),
      );
    }, PRESS_FEEDBACK_DELAY);
  };

  const releasePress = (): void => {
    // A release before the press ripple starts leaves the click its own ripple.
    clearTimeout(pressTimerRef.current);
    pressTimerRef.current = undefined;
    if (!hasPressedRef.current) return;
    // The browser sends the click right after touchend, and the click takes the
    // ripple over. A touch it sends no click for drops the ripple.
    pressTimerRef.current = setTimeout(cancelPress, PRESS_FEEDBACK_DELAY);
  };

  const cancelPress = (): void => {
    clearTimeout(pressTimerRef.current);
    pressTimerRef.current = undefined;
    if (!hasPressedRef.current) return;
    hasPressedRef.current = false;
    setRipple(null);
  };

  const startRipple = (e: MouseEvent<HTMLElement>, action: () => void): void => {
    if (pendingActionRef.current) return;

    // With reduced motion, the press shows no ripple and acts at once.
    if (window.matchMedia(REDUCED_MOTION_QUERY).matches) {
      action();
      return;
    }

    // A click before the press ripple starts gets its own ripple.
    clearTimeout(pressTimerRef.current);
    pressTimerRef.current = undefined;

    if (hasPressedRef.current) {
      hasPressedRef.current = false;
      if (!ripple) {
        action();
        return;
      }
      pendingActionRef.current = action;
      const elapsed = e.timeStamp - pressedAtRef.current;
      const takenOverAt = ripple.duration
        ? Math.min(Math.max(elapsed / ripple.duration, 0), 1)
        : 1;
      setRipple({ ...ripple, takenOverAt });
      return;
    }

    // A click from Enter or Space has no pointer position, so its ripple starts at
    // the center.
    const target = e.currentTarget;
    const targetRect = target.getBoundingClientRect();
    const isFromKeyboard = e.detail === 0;
    pendingActionRef.current = action;
    setRipple(
      isFromKeyboard
        ? rippleFrom(
            target,
            targetRect.left + targetRect.width / 2,
            targetRect.top + targetRect.height / 2,
          )
        : rippleFrom(target, e.clientX, e.clientY),
    );
  };

  const handleStart = useCallback((e: AnimationEvent): void => {
    pressedAtRef.current = e.timeStamp;
  }, []);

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
    rippleProps: ripple && {
      ripple,
      onStart: handleStart,
      onEnd: endRipple,
      onCancel: cancelRipple,
    },
    startRipple,
    pressRipple,
    releasePress,
    cancelPress,
  };
}
