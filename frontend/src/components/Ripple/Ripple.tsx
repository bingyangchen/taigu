import styles from "./Ripple.module.scss";
import type { RippleProps } from "./useRipple";

/** Draws a ripple from `useRipple`. Its parent positions it and clips its overflow. */
export default function Ripple({ ripple, onEnd }: RippleProps) {
  return (
    <span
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
