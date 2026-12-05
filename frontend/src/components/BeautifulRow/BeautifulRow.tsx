import React, {
  MouseEvent,
  MouseEventHandler,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import * as Icons from "../../icons";
import { useLatestRef } from "../../utils/useLatestRef";
import styles from "./BeautifulRow.module.scss";

interface Props {
  label?: string;
  children?: React.ReactNode | string;
  onClick?: MouseEventHandler;

  // Like Button's `waiting`: the row stays a button but ignores clicks.
  waiting?: boolean;
}

interface Ripple {
  diameter: number;
  left: number;
  top: number;
}

const RIPPLE_DURATION = 250;

export default function BeautifulRow({
  label,
  children,
  onClick,
  waiting = false,
}: Props) {
  const [ripple, setRipple] = useState<Ripple | null>(null);
  const pendingClickRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The click acts once the ripple ends, by which time the row may be waiting.
  const latestPropsRef = useLatestRef({ onClick, waiting });
  const labelId = useId();
  const valueId = useId();

  useEffect(
    () => () => {
      if (pendingClickRef.current) clearTimeout(pendingClickRef.current);
    },
    [],
  );

  const handleClick = (e: MouseEvent): void => {
    if (!onClick || waiting || pendingClickRef.current) return;
    const button = e.currentTarget as HTMLElement;
    const diameter = Math.max(button.clientWidth, button.clientHeight);
    const buttonRect = button.getBoundingClientRect();

    // A click from Enter or Space has no pointer position, so its ripple starts at
    // the center.
    const isFromKeyboard = e.detail === 0;
    const originX = isFromKeyboard ? buttonRect.width / 2 : e.clientX - buttonRect.left;
    const originY = isFromKeyboard ? buttonRect.height / 2 : e.clientY - buttonRect.top;
    setRipple({ diameter, left: originX - diameter / 2, top: originY - diameter / 2 });
    pendingClickRef.current = setTimeout(() => {
      pendingClickRef.current = null;
      setRipple(null);
      const latestProps = latestPropsRef.current;
      if (!latestProps.waiting) latestProps.onClick?.(e);
    }, RIPPLE_DURATION);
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
          {ripple && (
            <span
              className={styles.ripple}
              style={{
                width: `${ripple.diameter}px`,
                height: `${ripple.diameter}px`,
                left: `${ripple.left}px`,
                top: `${ripple.top}px`,
              }}
            />
          )}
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
    <div key={index} className={styles.s}>
      {line || " "}
    </div>
  ));
}
