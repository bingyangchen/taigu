import React, { type MouseEvent } from "react";
import { Link, useNavigate } from "react-router-dom";

import * as Icons from "../../icons";
import Ripple from "../Ripple/Ripple";
import { useRipple } from "../Ripple/useRipple";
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
  return <LinkedSummaryCard to={to}>{content}</LinkedSummaryCard>;
}

function LinkedSummaryCard({
  to,
  children,
}: {
  to: string;
  children: React.ReactNode;
}) {
  const navigate = useNavigate();
  const { rippleProps, startRipple } = useRipple();

  // Like a BeautifulRow, the card shows its ripple before it opens the page.
  const handleClick = (e: MouseEvent<HTMLAnchorElement>): void => {
    // A click that opens the link in a new tab or window stays the browser's.
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    startRipple(e, () => navigate(to));
  };

  return (
    <Link
      className={`${styles.summary_card} ${styles.linked}`}
      to={to}
      onClick={handleClick}
    >
      {children}
      <div className={styles.chevron} aria-hidden="true">
        <Icons.IconChevronRight sideLength="12" />
      </div>
      {rippleProps && (
        <span className={styles.ripple_clip}>
          <Ripple {...rippleProps} />
        </span>
      )}
    </Link>
  );
}
