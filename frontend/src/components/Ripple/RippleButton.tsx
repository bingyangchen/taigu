import { type MouseEvent, type ReactNode } from "react";

import Ripple from "./Ripple";
import styles from "./Ripple.module.scss";
import { useRipple } from "./useRipple";

interface Props {
  className?: string;
  "aria-label"?: string;
  "data-scroll-anchor"?: string;
  onClick: () => void;
  children: ReactNode;
}

/**
 * A button that, like a RippleLink, shows its ripple before it acts. Its class must
 * position it, and round its corners where it has any, which clip the ripple.
 */
export default function RippleButton({ onClick, children, ...buttonProps }: Props) {
  const { rippleProps, startRipple } = useRipple();

  const handleClick = (e: MouseEvent<HTMLButtonElement>): void => {
    startRipple(e, onClick);
  };

  return (
    <button {...buttonProps} type="button" onClick={handleClick}>
      {children}
      {rippleProps && (
        <span className={styles.clip}>
          <Ripple {...rippleProps} />
        </span>
      )}
    </button>
  );
}
