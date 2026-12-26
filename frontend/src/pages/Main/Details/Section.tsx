import { type ComponentPropsWithoutRef, type ReactNode, useId } from "react";

import { LoadFailedRow, Skeleton } from "../../../components";
import type { FailedLoad } from "../../../redux/slices/LoadStatusSlice";
import styles from "./Section.module.scss";

interface Props {
  title: string;

  /** At the end of the title's row. */
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}

/** One titled block of the stock details page. */
export default function Section({ title, action, className, children }: Props) {
  const titleId = useId();
  return (
    <SectionFrame titleId={titleId} className={className}>
      <div className={styles.header}>
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
        {action}
      </div>
      {children}
    </SectionFrame>
  );
}

/** The block without the title, for a section that shows a title of its own. */
export function SectionFrame({
  titleId,
  className = "",
  children,
}: {
  titleId: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`${styles.frame} ${className}`} aria-labelledby={titleId}>
      {children}
    </section>
  );
}

export function SectionTextButton({
  className = "",
  ...props
}: ComponentPropsWithoutRef<"button">) {
  return (
    <button type="button" className={`${styles.text_button} ${className}`} {...props} />
  );
}

// Until the data a section needs arrives, it shows a placeholder, never the copy for no
// data (STOCK-R6, STOCK-R8, STOCK-R9, STOCK-R18).
export function SectionSkeleton() {
  return <Skeleton className={styles.skeleton} />;
}

export function SectionLoadError({
  text,
  failure,
}: {
  text: string;
  failure: FailedLoad;
}) {
  return (
    <LoadFailedRow
      className={styles.load_error}
      message={<span>{text}</span>}
      failure={failure}
    />
  );
}
