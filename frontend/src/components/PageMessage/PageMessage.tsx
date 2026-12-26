import type { ReactNode } from "react";

import styles from "./PageMessage.module.scss";

interface Props {
  /** A short tag above the title, such as an error code. */
  label?: string;
  title: string;
  description: ReactNode;

  /** The buttons, with the main one last. */
  actions: ReactNode;

  /** Whether it is the whole screen, rather than a page inside a layout. */
  isWholeScreen?: boolean;
}

/**
 * What a page shows when its own content cannot be shown, in the middle of the space
 * between the header above the page, whose height the layout gives as
 * `--page-top-inset`, and the bottom navigation bar over it, as `--page-bottom-inset`.
 */
export default function PageMessage({
  label,
  title,
  description,
  actions,
  isWholeScreen = false,
}: Props) {
  const Container = isWholeScreen ? "main" : "div";
  return (
    <Container className={`${styles.main} ${isWholeScreen ? styles.whole_screen : ""}`}>
      <section className={styles.content}>
        {label && <p className={styles.label}>{label}</p>}
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.description}>{description}</p>
        <div className={styles.actions}>{actions}</div>
      </section>
    </Container>
  );
}
