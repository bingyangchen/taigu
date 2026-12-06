import { useEffect, useRef } from "react";

import styles from "./Ripple.module.scss";
import type { RippleProps } from "./useRipple";

/** Draws a ripple from `useRipple`. Its parent positions it and clips its overflow. */
export default function Ripple({ ripple, onEnd }: RippleProps) {
  const ref = useRef<HTMLSpanElement>(null);

  // An animation cancelled before it ends, as when an ancestor stops being displayed,
  // sends no animationend, and React has no prop for animationcancel. Ending the
  // ripple there too keeps the click's action from waiting forever.
  useEffect(() => {
    const element = ref.current;
    element?.addEventListener("animationcancel", onEnd);
    return () => element?.removeEventListener("animationcancel", onEnd);
  }, [onEnd]);

  return (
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
  );
}
