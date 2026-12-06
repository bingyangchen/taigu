import { memo } from "react";

import { FullLogo } from "../../components";
import { useAppSelector } from "../../redux/hooks";
import styles from "./HeaderForMain.module.scss";

function HeaderForMain() {
  const headerTitle = useAppSelector((state) => state.mainPage.headerTitle);

  return (
    <header className={styles.main}>
      {headerTitle ? (
        <div className={styles.title}>{headerTitle}</div>
      ) : (
        <FullLogo size="s" />
      )}
    </header>
  );
}

export default memo(HeaderForMain);
