import { memo } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { useAppSelector } from "../../redux/hooks";
import Env from "../../utils/env";
import { returnToSettings, settingsPagePath } from "../../utils/router";
import PageHeader from "../PageHeader/PageHeader";
import styles from "./HeaderForSettings.module.scss";

function HeaderForSettings() {
  const headerTitle = useAppSelector((state) => state.settingsPage.headerTitle);
  const location = useLocation();
  const navigate = useNavigate();

  const goToParentDirectory = (): void => {
    let currentPath = location.pathname;
    if (currentPath[currentPath.length - 1] === "/") {
      currentPath = currentPath.slice(0, -1);
    }
    const parentDirectory = currentPath.substring(0, currentPath.lastIndexOf("/"));
    if (parentDirectory === `${Env.frontendRootPath}${settingsPagePath}`) {
      returnToSettings({ location, navigate });
      return;
    }
    navigate(parentDirectory || Env.frontendRootPath, { replace: true });
  };

  return (
    <PageHeader
      className={styles.main}
      title={headerTitle}
      backHint="上一頁"
      onBack={goToParentDirectory}
    />
  );
}

export default memo(HeaderForSettings);
