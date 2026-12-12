import React from "react";

import * as Icons from "../../icons";
import Button from "../Button/Button";
import styles from "./EmptyState.module.scss";

export interface EmptyStateAction {
  label: string;
  onClick: () => void;
  waiting?: boolean;
}

interface Props {
  icon?: React.ReactNode;
  title: string;
  description: string;

  /** At most two: the first is the primary action, the second a secondary one. */
  actions?: EmptyStateAction[];

  /** Inside a block that has its own title, such as a card. */
  isCompact?: boolean;
  role?: React.AriaRole;
}

/**
 * What a list or a page shows when it has nothing to show: on first use, when a
 * search finds nothing, or when its data failed to load (see LoadFailedState).
 */
export default function EmptyState({
  icon,
  title,
  description,
  actions = [],
  isCompact = false,
  role,
}: Props) {
  return (
    <div className={`${styles.main} ${isCompact ? styles.compact : ""}`} role={role}>
      {icon && (
        <div className={styles.icon} aria-hidden="true">
          {icon}
        </div>
      )}
      <h2 className={styles.title}>{title}</h2>
      <p className={styles.description}>
        <ClauseText text={description} />
      </p>
      {actions.length > 0 && (
        <div className={styles.actions}>
          {actions.map((action, index) => (
            <Button
              key={action.label}
              variant={index === 0 ? "primary_fill" : "primary"}
              size="l"
              round
              waiting={action.waiting}
              onClick={action.onClick}
            >
              {action.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

/** REC-R29's state of a page whose data failed to load. */
export function LoadFailedState({
  isRetrying,
  onRetry,
}: {
  isRetrying: boolean;
  onRetry: () => void;
}) {
  return (
    <EmptyState
      icon={<Icons.IconExclamation sideLength="32" />}
      title="無法取得你的資料"
      description="可能是網路或服務暫時出了問題，你的資料不會因此遺失。"
      actions={[{ label: "重試", onClick: onRetry, waiting: isRetrying }]}
      role="status"
    />
  );
}

/**
 * A sentence that wraps between its clauses, so no line starts with punctuation or
 * holds a lone character; a clause wider than the line still wraps inside itself.
 */
export function ClauseText({ text }: { text: string }) {
  return text.split(/(?<=[，。；：])/u).map((clause, index) => (
    <span key={index} className={styles.clause}>
      {clause}
    </span>
  ));
}
