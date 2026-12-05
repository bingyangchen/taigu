import React, { MouseEvent, MouseEventHandler, useId, useState } from "react";

import * as Icons from "../../icons";
import styles from "./BeautifulRow.module.scss";

interface Props {
  label?: string;
  children?: React.ReactNode | string;
  onClick?: MouseEventHandler;
}

interface Ripple {
  diameter: number;
  left: number;
  top: number;
}

export default function BeautifulRow({ label, children, onClick }: Props) {
  const [ripple, setRipple] = useState<Ripple | null>(null);
  const labelId = useId();
  const valueId = useId();

  const handleClick = (e: MouseEvent): void => {
    if (!onClick) return;
    const button = e.currentTarget as HTMLElement;
    const diameter = Math.max(button.clientWidth, button.clientHeight);
    const buttonRect = button.getBoundingClientRect();

    // A click from Enter or Space has no pointer position, so its ripple starts at
    // the center.
    const isFromKeyboard = e.detail === 0;
    const originX = isFromKeyboard ? buttonRect.width / 2 : e.clientX - buttonRect.left;
    const originY = isFromKeyboard ? buttonRect.height / 2 : e.clientY - buttonRect.top;
    setRipple({ diameter, left: originX - diameter / 2, top: originY - diameter / 2 });
    setTimeout(() => {
      setRipple(null);
      onClick(e);
    }, 250);
  };

  return (
    <div className={`${styles.main} ${onClick ? styles.reactive : ""}`}>
      {onClick && (
        <button
          type="button"
          className={styles.mask}
          aria-labelledby={label ? `${labelId} ${valueId}` : valueId}
          onClick={handleClick}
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
        <div id={labelId} className={styles.label}>
          {label}
        </div>
      )}
      <div id={valueId} className={styles.value}>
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
