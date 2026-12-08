import { type MouseEvent } from "react";
import { Link, type LinkProps, useNavigate } from "react-router-dom";

import Ripple from "./Ripple";
import styles from "./Ripple.module.scss";
import { useRipple } from "./useRipple";

// Props that change how the link navigates, such as `replace` or `target`, are left
// out, because the click navigates on its own once the ripple ends. Attributes that
// only describe the link, such as an `aria-label`, can be added.
type Props = Pick<LinkProps, "className" | "state" | "children"> & {
  to: string;
  "data-scroll-anchor"?: string;
};

/**
 * A link that, like a BeautifulRow, shows its ripple before it opens the page. Its
 * class must position it and round its corners, which clip the ripple.
 */
export default function RippleLink({ to, state, children, ...linkProps }: Props) {
  const navigate = useNavigate();
  const { rippleProps, startRipple } = useRipple();

  const handleClick = (e: MouseEvent<HTMLAnchorElement>): void => {
    // A click that opens the link in a new tab or window stays the browser's.
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    startRipple(e, () => navigate(to, { state }));
  };

  return (
    <Link {...linkProps} to={to} state={state} onClick={handleClick}>
      {children}
      {rippleProps && (
        <span className={styles.clip}>
          <Ripple {...rippleProps} />
        </span>
      )}
    </Link>
  );
}
