import { useEffect, useRef } from "react";

import styles from "./Ripple.module.scss";
import type { RippleProps } from "./useRipple";

/**
 * Draws a ripple from `useRipple`, clipped to its parent's box and rounded corners.
 * Its parent must be positioned.
 */
export default function Ripple({ ripple, onEnd, onCancel }: RippleProps) {
  const ref = useRef<HTMLSpanElement>(null);

  // An animation cancelled before it ends, as when an ancestor stops being displayed,
  // sends no animationend, and React has no prop for animationcancel. The control is
  // then off screen, so the ripple ends without its action, and the next click works.
  useEffect(() => {
    const element = ref.current;
    element?.addEventListener("animationcancel", onCancel);
    return () => element?.removeEventListener("animationcancel", onCancel);
  }, [onCancel]);

  return (
    <span className={styles.clip}>
      <span
        ref={ref}
        className={styles.main}
        aria-hidden="true"
        data-ripple
        style={{
          width: `${ripple.diameter}px`,
          height: `${ripple.diameter}px`,
          left: `${ripple.left}px`,
          top: `${ripple.top}px`,
        }}
        onAnimationEnd={onEnd}
      />
    </span>
  );
}
