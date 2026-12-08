import React, { MouseEvent, MouseEventHandler, useId } from "react";

import * as Icons from "../../icons";
import { useLatestRef } from "../../utils/useLatestRef";
import Ripple from "../Ripple/Ripple";
import { useRipple } from "../Ripple/useRipple";
import styles from "./BeautifulRow.module.scss";

interface Props {
  label?: string;
  children?: React.ReactNode | string;
  onClick?: MouseEventHandler;

  // Like Button's `waiting`: the row stays a button but ignores clicks.
  waiting?: boolean;
}

export default function BeautifulRow({
  label,
  children,
  onClick,
  waiting = false,
}: Props) {
  const { rippleProps, startRipple } = useRipple();

  // The click acts once the ripple ends, by which time the row may be waiting.
  const latestPropsRef = useLatestRef({ onClick, waiting });
  const labelId = useId();
  const valueId = useId();

  const handleClick = (e: MouseEvent<HTMLButtonElement>): void => {
    if (!onClick || waiting) return;
    startRipple(e, () => {
      const latestProps = latestPropsRef.current;
      if (!latestProps.waiting) latestProps.onClick?.(e);
    });
  };

  // The button reads the row's text as its name, so the text itself is hidden from
  // screen readers, which would otherwise read it twice.
  const isTextInButtonName = Boolean(onClick);
  return (
    <div className={`${styles.main} ${onClick ? styles.reactive : ""}`}>
      {onClick && (
        <button
          type="button"
          className={styles.mask}
          aria-labelledby={label ? `${labelId} ${valueId}` : valueId}
          aria-busy={waiting || undefined}
          aria-disabled={waiting || undefined}
          data-waiting={waiting ? "" : undefined}
          onClick={handleClick}
          // Holding Enter repeats the keydown, and each one clicks the button again.
          onKeyDown={(e) => {
            if (e.repeat) e.preventDefault();
          }}
        >
          {rippleProps && <Ripple {...rippleProps} />}
        </button>
      )}
      {label && (
        <div
          id={labelId}
          className={styles.label}
          aria-hidden={isTextInButtonName || undefined}
        >
          {label}
        </div>
      )}
      <div
        id={valueId}
        className={styles.value}
        aria-hidden={isTextInButtonName || undefined}
      >
        {typeof children === "string" ? renderLines(children) : children}
      </div>
      {onClick && (
        <div className={styles.tail_mark}>
          <Icons.IconChevronRight sideLength="13" />
        </div>
      )}
    </div>
  );
}

function renderLines(text: string): React.ReactNode {
  return text.split("\n").map((line, index) => (
    <div key={index} className={styles.string}>
      {line || " "}
    </div>
  ));
}
