import { Link, useLocation } from "react-router-dom";

import { Subpage } from "../../types";
import {
  getMainTabAriaCurrent,
  getMainTabPath,
  isMainTabActive,
  mainTabNavigationState,
} from "../../utils/mainNavigation";
import Tooltip from "../Tooltip/Tooltip";
import styles from "./NavTab.module.scss";

interface Props {
  page: Subpage;
  iconOnly?: boolean;
}

export default function NavTab({ page, iconOnly }: Props) {
  const location = useLocation();
  const className = `${styles.tab} ${iconOnly ? styles.icon_only : ""}`;
  const content = (
    <>
      <div className={styles.icon_outer}>{page.icon}</div>
      <span className={styles.label}>{page.name}</span>
    </>
  );
  const tab =
    getMainTabPath(location) === page.path ? (
      <div // Not a link, so clicking the current tab does not navigate to it again.
        className={`${className} ${styles.active}`}
        aria-current="page"
      >
        {content}
      </div>
    ) : (
      <Link
        to={page.path}
        className={`${className} ${isMainTabActive(location.pathname, page.path) ? styles.active : ""}`}
        aria-current={getMainTabAriaCurrent(location.pathname, page.path)}
        state={mainTabNavigationState}
      >
        {content}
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
