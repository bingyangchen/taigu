import { memo } from "react";
import { useLocation, useMatches, useNavigate } from "react-router-dom";

import Env from "../../utils/env";
import {
  returnToSettings,
  type SettingsPageHandle,
  settingsPagePath,
} from "../../utils/router";
import PageHeader from "../PageHeader/PageHeader";
import styles from "./HeaderForSettings.module.scss";

interface Props {
  /** Sets the row's alignment variables, as PageHeader's `className` describes. */
  className?: string;
}

function HeaderForSettings({ className }: Props) {
  // From the route rather than the page, which may fail to render (PUB-R12).
  const pageHandle = useMatches().at(-1)?.handle as SettingsPageHandle | undefined;
  const location = useLocation();
  const navigate = useNavigate();

  let currentPath = location.pathname;
  if (currentPath[currentPath.length - 1] === "/") {
    currentPath = currentPath.slice(0, -1);
  }
  const parentDirectory = currentPath.substring(0, currentPath.lastIndexOf("/"));
  const isSubpage = parentDirectory === `${Env.frontendRootPath}${settingsPagePath}`;

  const goToParentDirectory = (): void => {
    if (isSubpage) {
      returnToSettings({ location, navigate });
      return;
    }
    navigate(parentDirectory || Env.frontendRootPath, { replace: true });
  };

  return (
    <PageHeader
      className={[styles.main, className].filter(Boolean).join(" ")}
      title={pageHandle?.headerTitle}
      backHint={isSubpage ? "回帳號與設定" : "回儀表板"}
      onBack={goToParentDirectory}
    />
  );
}

export default memo(HeaderForSettings);
