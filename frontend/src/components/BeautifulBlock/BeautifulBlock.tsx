import React from "react";

import styles from "./BeautifulBlock.module.scss";

interface Props {
  title?: string;
  children: React.ReactNode;
}

export default function BeautifulBlock({ title, children }: Props) {
  return (
    <div className={styles.main}>
      {title && <h2 className={styles.title}>{title}</h2>}
      <div className={styles.content}>{children}</div>
    </div>
  );
}
