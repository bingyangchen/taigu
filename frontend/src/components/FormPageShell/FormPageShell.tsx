import React, { useRef, useState } from "react";

import { useHoldReloadWhileFilling } from "../../utils/appUpdate";
import Button, { type Props as ButtonProps } from "../Button/Button";
import DiscardChangesModal from "../DiscardChangesModal/DiscardChangesModal";
import PageHeader from "../PageHeader/PageHeader";
import styles from "./FormPageShell.module.scss";

interface Props {
  title: React.ReactNode;
  children: React.ReactNode;
  /** Where the back button goes: its name, also shown on hover. */
  backHint: string;
  /** Runs once the user leaves, after confirming the discard when the form is dirty. */
  onBack: () => void;
  submitButtonProps?: ButtonProps;
  isDirty?: boolean;
  titleRef?: React.Ref<HTMLHeadingElement>;
  sectionRef?: React.Ref<HTMLElement>;
  /** The element that scrolls the form, when it is not the shell's own body. */
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
  className?: string;
  bodyClassName?: string;
  style?: React.CSSProperties;
}

export default function FormPageShell({
  title,
  children,
  backHint,
  onBack,
  submitButtonProps,
  isDirty,
  titleRef,
  sectionRef,
  scrollContainerRef,
  className,
  bodyClassName,
  style,
}: Props) {
  const [isConfirmingDiscard, setIsConfirmingDiscard] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  useHoldReloadWhileFilling();

  const handleClickBack = (): void => {
    if (isDirty) {
      setIsConfirmingDiscard(true);
      return;
    }
    onBack();
  };

  return (
    <>
      <section
        ref={sectionRef}
        className={`${styles.main} ${className ?? ""}`}
        style={style}
      >
        <PageHeader
          className={styles.header}
          title={title}
          titleRef={titleRef}
          backHint={backHint}
          onBack={handleClickBack}
          scrollContainerRef={scrollContainerRef ?? bodyRef}
          actions={
            submitButtonProps && (
              <Button
                variant="primary"
                size="s"
                className={styles.submit_button}
                disabled={submitButtonProps.disabled}
                waiting={submitButtonProps.waiting}
                canTriggerByEnter={submitButtonProps.canTriggerByEnter}
                onClick={submitButtonProps.onClick}
              >
                {submitButtonProps.children}
              </Button>
            )
          }
        />
        <div
          ref={bodyRef}
          className={`${styles.body} ${bodyClassName ?? ""}`}
          data-page-scroll
        >
          {children}
        </div>
      </section>
      {isConfirmingDiscard && (
        <DiscardChangesModal
          onKeepEditing={() => setIsConfirmingDiscard(false)}
          onDiscard={onBack}
        />
      )}
    </>
  );
}
