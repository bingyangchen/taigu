import { type ComponentPropsWithoutRef, type ReactNode, useId } from "react";

import { LoadFailedRow } from "../../../components/EmptyState/EmptyState";
import Skeleton from "../../../components/Skeleton/Skeleton";
import type { FailedLoad } from "../../../redux/slices/LoadStatusSlice";
import styles from "./Section.module.scss";

interface Props {
  title: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}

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
