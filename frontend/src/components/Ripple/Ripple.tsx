import { type MouseEvent, useEffect, useRef, useState } from "react";

import { REDUCED_MOTION_QUERY } from "../../utils/mediaQuery";
import styles from "./Ripple.module.scss";

export interface RippleState {
  diameter: number;
  left: number;
  top: number;
}

// Outlasts the ripple's `--duration-base` animation, so the action follows a ripple
// the user has seen finish.
const RIPPLE_DURATION = 250;

/**
 * A ripple from the point clicked that runs the click's action once it ends, so the
 * user sees the press before the screen changes. A click while one is pending is
 * ignored, so a held key acts once.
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
    }, RIPPLE_DURATION);
  };

  return { ripple, startRipple };
}

/** Draws a ripple from `useRipple`. Its parent positions it and clips its overflow. */
export default function Ripple({ ripple }: { ripple: RippleState }) {
  return (
    <span
      className={styles.main}
      aria-hidden="true"
      style={{
        width: `${ripple.diameter}px`,
        height: `${ripple.diameter}px`,
        left: `${ripple.left}px`,
        top: `${ripple.top}px`,
      }}
    />
  );
}
