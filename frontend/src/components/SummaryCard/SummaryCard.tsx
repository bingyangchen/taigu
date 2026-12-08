import React from "react";

import * as Icons from "../../icons";
import RippleLink from "../Ripple/RippleLink";
import styles from "./SummaryCard.module.scss";

interface Props {
  title: string;
  children: React.ReactNode;

  // The page the card opens. Without it, the card only shows its figure.
  to?: string;
}

export default function SummaryCard({ title, children, to }: Props) {
  const content = (
    <>
      <div className={styles.title}>{title}</div>
      <div className={styles.price}>{children}</div>
    </>
  );
  if (!to) return <div className={styles.summary_card}>{content}</div>;
  return (
    <RippleLink className={`${styles.summary_card} ${styles.linked}`} to={to}>
      {content}
      <div className={styles.chevron} aria-hidden="true">
        <Icons.IconChevronRight sideLength="12" />
      </div>
    </RippleLink>
  );
}
