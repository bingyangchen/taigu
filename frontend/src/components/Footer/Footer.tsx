import { Link, useLocation } from "react-router-dom";

import type { Subpage } from "../../types";
import {
  getMainTabPath,
  isMainTabActive,
  mainTabNavigationState,
} from "../../utils/mainNavigation";
import styles from "./Footer.module.scss";

interface Props {
  subpages: Subpage[];
}

export default function Footer({ subpages }: Props) {
  const location = useLocation();
  return (
    <nav className={styles.main} aria-label="主選單">
      {subpages.map((subpage, idx) => {
        const isHighlighted = isMainTabActive(location.pathname, subpage.path);
        return getMainTabPath(location) === subpage.path ? (
          <div // Not a link, so tapping the current tab does not navigate to it again.
            key={idx}
            className={`${styles.icon_outer} ${styles.active}`}
            aria-current="page"
          >
            <div className={styles.icon_inner}>{subpage.icon_bold ?? subpage.icon}</div>
            <div className={styles.label}>{subpage.name}</div>
          </div>
        ) : (
          <Link
            to={subpage.path}
            key={idx}
            className={`${styles.icon_outer} ${isHighlighted ? styles.active : ""}`}
            // On a subpage, the tab holds the current page but is not it.
            aria-current={isHighlighted ? "true" : undefined}
            state={mainTabNavigationState}
          >
            <div className={styles.icon_inner}>
              {isHighlighted ? (subpage.icon_bold ?? subpage.icon) : subpage.icon}
            </div>
            <div className={styles.label}>{subpage.name}</div>
          </Link>
        );
      })}
    </nav>
  );
}
