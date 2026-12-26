import { memo } from "react";

import FullLogo from "../FullLogo/FullLogo";
import styles from "./HeaderForMain.module.scss";

function HeaderForMain() {
  return (
    <header className={styles.main}>
      <FullLogo size="s" />
    </header>
  );
}

export default memo(HeaderForMain);
