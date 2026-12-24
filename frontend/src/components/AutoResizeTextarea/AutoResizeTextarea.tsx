import { ChangeEventHandler, useId, useLayoutEffect, useRef } from "react";

import NoticeText from "../NoticeText/NoticeText";
import styles from "./AutoResizeTextarea.module.scss";

interface Props {
  value: string;
  placeholder?: string;
  autoFocus?: boolean;
  error?: string | null;
  onChange?: ChangeEventHandler;
}

export default function AutoResizeTextarea({
  value,
  placeholder,
  autoFocus,
  error,
  onChange,
}: Props) {
  const errorId = useId();
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    textarea.style.height = "32px";
    textarea.style.height = `${textarea.scrollHeight}px`;
  });

  useLayoutEffect(() => {
    if (!autoFocus) return;
    const input = textareaRef.current;
    if (!input) return;

    input.setSelectionRange(input.value.length, input.value.length);
    input.focus();
  }, [autoFocus]);

  return (
    <div className={styles.main}>
      <textarea
        value={value}
        onChange={onChange ?? (() => {})}
        placeholder={placeholder}
        ref={textareaRef}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
      />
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
