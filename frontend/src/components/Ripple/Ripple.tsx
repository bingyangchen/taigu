import styles from "./Ripple.module.scss";
import type { RippleState } from "./useRipple";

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
