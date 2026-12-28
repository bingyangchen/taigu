import React from "react";

import * as Icons from "../../icons";
import type { FailedLoad } from "../../redux/slices/LoadStatusSlice";
import { makeRetryHandler } from "../../utils/appUpdate";
import Button from "../Button/Button";
import ClauseText from "../ClauseText/ClauseText";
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
      {icon && <div className={styles.icon}>{icon}</div>}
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
export function LoadFailedState({ failure }: { failure: FailedLoad }) {
  return (
    <EmptyState
      icon={<Icons.IconExclamation sideLength="32" />}
      title="無法取得你的資料"
      description="可能是網路或服務暫時出了問題，你的資料不會因此遺失。"
      actions={[
        {
          label: "重試",
          onClick: makeRetryHandler(failure.retry),
          waiting: failure.isRetrying,
        },
      ]}
      role="status"
    />
  );
}

/**
 * A block's line for data that failed to load: `message`, and a 「重試」 that runs
 * `failure.retry` and waits while `failure.isRetrying`. `className` sets the line's
 * spacing and text style.
 */
export function LoadFailedRow({
  message,
  failure,
  className,
}: {
  message: React.ReactNode;
  failure: FailedLoad;
  className?: string;
}) {
  return (
    <div className={`${styles.load_failed_row} ${className ?? ""}`} role="status">
      {message}
      <Button
        type="button"
        variant="primary"
        size="l"
        className={styles.row_retry_button}
        waiting={failure.isRetrying}
        onClick={makeRetryHandler(failure.retry)}
      >
        重試
      </Button>
    </div>
  );
}
