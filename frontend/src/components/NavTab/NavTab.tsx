import { MouseEventHandler } from "react";
import { Link, useLocation } from "react-router-dom";

import { Subpage } from "../../types";
import {
  getMainTabPath,
  isMainTabActive,
  mainTabNavigationState,
} from "../../utils/mainNavigation";
import Tooltip from "../Tooltip/Tooltip";
import styles from "./NavTab.module.scss";

interface Props {
  page: Subpage;
  onClick?: MouseEventHandler;
  changeColor?: boolean;
  replace?: boolean;
  isCustomActive?: boolean;
  iconOnlyLabel?: string;
  iconOnly?: boolean;
  restoreTabPosition?: boolean;
}

export default function NavTab({
  page,
  onClick,
  changeColor,
  replace,
  isCustomActive,
  iconOnlyLabel,
  iconOnly,
  restoreTabPosition,
}: Props) {
  const location = useLocation();
  const isActive = isMainTabActive(location.pathname, page.path);
  const isCurrentTab = restoreTabPosition
    ? getMainTabPath(location) === page.path
    : isActive;
  const isHighlighted = changeColor && isActive;
  const tab =
    (isCustomActive === undefined && isCurrentTab) || isCustomActive ? (
      <div // Not a link, so clicking the current tab does not navigate to it again.
        className={`${styles.tab} ${changeColor ? styles.active : ""} ${iconOnly ? styles.icon_only : ""}`}
        aria-label={iconOnlyLabel}
        // A custom active tab marks a section of the page, not a page.
        aria-current={isCustomActive ? "true" : "page"}
      >
        <div className={styles.icon_outer}>{page.icon}</div>
        <span className={styles.label}>{page.name}</span>
      </div>
    ) : (
      <Link
        to={page.path}
        className={`${styles.tab} ${iconOnly ? styles.icon_only : ""} ${isHighlighted ? styles.active : ""}`}
        // On a subpage, the tab holds the current page but is not it.
        aria-current={isHighlighted ? "true" : undefined}
        onClick={onClick}
        replace={replace ?? false}
        state={restoreTabPosition ? mainTabNavigationState : undefined}
        aria-label={iconOnlyLabel}
      >
        <div className={styles.icon_outer}>{page.icon}</div>
        <span className={styles.label}>{page.name}</span>
      </Link>
    );
  return iconOnly ? (
    <Tooltip content={page.name} side="right">
      {tab}
    </Tooltip>
  ) : (
    tab
  );
}
