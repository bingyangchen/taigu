import React, { ChangeEvent, useId, useState } from "react";

import styles from "./LabeledInput.module.scss";

interface Props {
  title: string;
  type?: "text" | "date";
  inputMode?:
    | "none"
    | "text"
    | "tel"
    | "url"
    | "email"
    | "numeric"
    | "decimal"
    | "search";
  value: string;
  onChange?: React.Dispatch<string>;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  suffix?: React.ReactNode;
  invalid?: boolean;
  describedBy?: string;
  max?: string;
}

export default function LabeledInput({
  title,
  type = "text",
  inputMode,
  value,
  onChange,
  inputRef,
  suffix,
  invalid,
  describedBy,
  max,
}: Props) {
  const [isInputFocused, setIsInputFocused] = useState(false);
  const inputId = useId();

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    onChange?.(e.target.value);
  };

  return (
    <fieldset
      className={`${styles.main} ${isInputFocused ? styles.focused : ""} ${
        invalid ? styles.invalid : ""
      }`}
    >
      <legend className={isInputFocused ? styles.focused : ""}>{title}</legend>
      <input
        id={inputId}
        ref={inputRef}
        aria-label={title}
        type={type}
        inputMode={inputMode}
        value={value}
        onChange={handleInputChange}
        autoComplete="off"
        aria-describedby={describedBy}
        max={max}
        onFocus={() => setIsInputFocused(true)}
        onBlur={() => setIsInputFocused(false)}
      />
      {suffix && <span className={styles.suffix}>{suffix}</span>}
    </fieldset>
  );
}
