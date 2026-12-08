import { type CSSProperties, useEffect, useRef } from "react";

import styles from "./Ripple.module.scss";
import type { RippleProps, RippleState } from "./useRipple";

function circleStyle(ripple: RippleState): CSSProperties {
  const style: CSSProperties & Record<`--${string}`, string> = {
    width: `${ripple.diameter}px`,
    height: `${ripple.diameter}px`,
    left: `${ripple.left}px`,
    top: `${ripple.top}px`,
  };
  if (ripple.takenOverAt !== undefined) {
    // Changing an animation's speed while it runs makes Safari draw it from the
    // start again, so a ripple that a click takes over runs a new animation from
    // the size it had reached.
    style["--ripple-start-scale"] = `${2 * ripple.takenOverAt}`;
    style.animationDuration = `calc(var(--duration-base) * ${1 - ripple.takenOverAt})`;
  } else if (ripple.duration !== undefined) {
    style.animationDuration = `${ripple.duration}ms`;
  }
  return style;
}

/**
 * Draws a ripple from `useRipple`, clipped to its parent's box and rounded corners.
 * Its parent must be positioned.
 */
export default function Ripple({ ripple, onStart, onEnd, onCancel }: RippleProps) {
  return (
    <span className={styles.clip}>
      <Circle
        key={ripple.takenOverAt === undefined ? "own" : "taken-over"}
        ripple={ripple}
        onStart={onStart}
        onEnd={onEnd}
        onCancel={onCancel}
      />
    </span>
  );
}

function Circle({ ripple, onStart, onEnd, onCancel }: RippleProps) {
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
    <span
      ref={ref}
      className={styles.main}
      aria-hidden="true"
      data-ripple
      style={circleStyle(ripple)}
      onAnimationStart={onStart}
      onAnimationEnd={onEnd}
    />
  );
}
