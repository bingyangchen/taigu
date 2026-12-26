import React, { ChangeEvent, useId, useLayoutEffect, useRef } from "react";

import NoticeText from "../NoticeText/NoticeText";
import styles from "./LabeledInputV2.module.scss";

interface Props {
  title: string;
  value: string;
  error?: string | null;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  onChange?: React.Dispatch<string>;
  autoFocus?: boolean;
}

export default function LabeledInputV2({
  title,
  value,
  error,
  inputRef,
  onChange,
  autoFocus,
}: Props) {
  const ownInputRef = useRef<HTMLInputElement>(null);
  const resolvedInputRef = inputRef ?? ownInputRef;
  const inputId = useId();
  const errorId = useId();

  useLayoutEffect(() => {
    if (!autoFocus) return;
    const input = resolvedInputRef.current;
    if (!input) return;
    input.setSelectionRange(input.value.length, input.value.length);
    input.focus();
  }, [autoFocus, resolvedInputRef]);

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    onChange?.(e.target.value);
  };

  return (
    <div className={styles.main}>
      <div className={styles.row}>
        <label className={styles.label} htmlFor={inputId}>
          {title}
        </label>
        <div className={styles.inputWrapper}>
          <input
            id={inputId}
            ref={resolvedInputRef}
            type="text"
            value={value}
            onChange={handleInputChange}
            autoComplete="off"
            aria-describedby={error ? errorId : undefined}
            className={styles.input}
          />
        </div>
      </div>
      {error && (
        <NoticeText
          notice={{ tone: "error", text: error }}
          id={errorId}
          className={styles.error}
        />
      )}
    </div>
  );
}
