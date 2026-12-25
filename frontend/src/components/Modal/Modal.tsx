import * as Dialog from "@radix-ui/react-dialog";
import * as VisuallyHidden from "@radix-ui/react-visually-hidden";
import React, { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import {
  type BlockerFunction,
  NavigationType,
  useBlocker,
  useLocation,
  useNavigate,
} from "react-router-dom";

import { Button, RoundButton } from "../../components";
import * as Icons from "../../icons";
import {
  type CloseActiveModalEvent,
  closeActiveModalEventName,
  isTapOnClosedLayer,
} from "../../utils/modal";
import { MODAL_HASH } from "../../utils/router";
import { useLatestRef } from "../../utils/useLatestRef";
import { useReturnFocusOnClose } from "../../utils/useReturnFocusOnClose";
import { Props as ButtonProps } from "../Button/Button";
import styles from "./Modal.module.scss";

interface Props {
  title?: React.ReactNode;
  description?: string;
  children?: React.ReactNode;

  /** `onClick` returns false when what it ran failed and the modal stays open. */
  submitButtonProps?: Omit<ButtonProps, "onClick"> & {
    onClick?: (_event: React.MouseEvent<HTMLButtonElement>) => unknown;
  };

  /**
   * Runs once the submit button's `onClick` has succeeded. A confirmation that does not
   * manage the history closes the layer below it here and not in `onClick`: an editor
   * page closes by going back, which only from here on is not taken for the user's Back.
   */
  onSubmitted?: () => void;

  /**
   * The X, Escape, a click outside and Back run this button too, so none of them
   * closes the modal while it is `disabled`.
   */
  discardButtonProps?: ButtonProps;
  silentBackground?: boolean;
  noX?: boolean;
  noFooter?: boolean;
  layout?: "compact" | "auto" | "fullScreen" | "editor";
  transparent?: boolean;

  /**
   * False for a confirmation opened over a layer that owns the history entry, such as
   * an editor, or over a page. Back then answers the confirmation the way its
   * discard button does and stays on that layer, instead of reaching it.
   */
  manageHistory?: boolean;
  visualLayer?: "base" | "nested";

  /** Replaces the default Escape handling, which runs the discard button. */
  onEscapeKeyDown?: (_event: KeyboardEvent) => void;

  onOpenAutoFocus?: (_event: Event) => void;

  staysOpenOnQuotaExceeded?: boolean;

  /**
   * Runs instead of the discard button when the app closes the modal, such as when
   * the user leaves for the plan page. Pass it when the discard button asks for
   * confirmation.
   */
  onCloseByApp?: () => void | Promise<void>;
}

const layoutToClassName: Record<NonNullable<Props["layout"]>, string> = {
  compact: styles.compact,
  auto: styles.auto,
  fullScreen: styles.full_screen,
  editor: styles.editor,
};

export default function Modal(props: Props) {
  const {
    title,
    description,
    children,
    submitButtonProps,
    onSubmitted,
    discardButtonProps,
    silentBackground,
    noX,
    noFooter,
    layout,
    transparent,
    manageHistory,
    visualLayer,
    onEscapeKeyDown,
    onOpenAutoFocus,
  } = props;
  const location = useLocation();
  const navigate = useNavigate();
  const returnFocus = useReturnFocusOnClose();

  // Timers, the global close event and the unmount cleanup act on the props and
  // location of the latest render, not on those of the render that set them up.
  const latestRenderRef = useLatestRef({ props, location, navigate });

  const isClosingFromGlobalEventRef = useRef(false);
  const isUnmountedRef = useRef(false);

  const hasSubmittedRef = useRef(false);

  // The location this modal's history entry was pushed on top of. Back from the
  // entry lands on it again, even when another modal pushed its own entry above.
  const keyBeforeHistoryEntryRef = useRef<string | null>(null);
  const historyEntryKeyRef = useRef<string | null>(null);
  const previousLocationRef = useRef(location);

  const isOnHistoryEntry = useCallback(
    (): boolean =>
      historyEntryKeyRef.current !== null &&
      latestRenderRef.current.location.key === historyEntryKeyRef.current,
    [latestRenderRef],
  );
  const pushHistoryEntry = useCallback((): void => {
    const { location: latestLocation, navigate: latestNavigate } =
      latestRenderRef.current;
    keyBeforeHistoryEntryRef.current = latestLocation.key;
    historyEntryKeyRef.current = null;

    // Main and Settings go back again when two adjacent entries share a URL and
    // state, which would pop a modal opened on top of another. A state object of
    // its own keeps this entry apart from the one below it.
    latestNavigate(
      { search: latestLocation.search, hash: MODAL_HASH },
      { state: { modalHistoryEntry: true } },
    );
  }, [latestRenderRef]);

  /**
   * The browser's Back button pops this modal's history entry. When the discard
   * handler keeps the modal open, such as an editor asking 「捨棄變更？」, the entry
   * is pushed again so that the next Back still reaches the modal first.
   */
  const restoreHistoryEntryIfStillOpen = useCallback((): void => {
    if (isUnmountedRef.current || keyBeforeHistoryEntryRef.current !== null) return;
    pushHistoryEntry();
  }, [pushHistoryEntry]);

  const handleClickDiscard = useCallback(
    async (e: React.MouseEvent<Element>): Promise<void> => {
      const latestDiscardButtonProps = latestRenderRef.current.props.discardButtonProps;
      if (latestDiscardButtonProps?.disabled) return;
      await latestDiscardButtonProps?.onClick?.(
        e as React.MouseEvent<HTMLButtonElement>,
      );
    },
    [latestRenderRef],
  );

  /** Pops this modal's history entry when it unmounts. */
  const leaveOnUnmount = useCallback((): void => {
    const { props: latestProps, navigate: latestNavigate } = latestRenderRef.current;
    if (
      latestProps.manageHistory !== false &&
      !isClosingFromGlobalEventRef.current &&
      isOnHistoryEntry()
    ) {
      latestNavigate(-1);
    }
  }, [isOnHistoryEntry, latestRenderRef]);

  useLayoutEffect(() => {
    isUnmountedRef.current = false;
    const handleGlobalCloseActiveModalEvent = (event: Event): void => {
      const { detail } = event as CloseActiveModalEvent;
      const latestProps = latestRenderRef.current.props;
      if (detail.reason === "quotaExceeded") {
        if (detail.handled || latestProps.staysOpenOnQuotaExceeded) return;
        detail.handled = true;
      }
      detail.pendingCloseCount += 1;
      if (detail.reason === "navigation" && keyBeforeHistoryEntryRef.current !== null) {
        detail.historyEntryCount += 1;
      }
      isClosingFromGlobalEventRef.current = true;
      if (detail.reason === "quotaExceeded" && isOnHistoryEntry()) {
        latestRenderRef.current.navigate(-1);
      }
      const close = latestProps.onCloseByApp
        ? async () => await latestRenderRef.current.props.onCloseByApp?.()
        : () => handleClickDiscard({} as React.MouseEvent<Element>);
      close()
        .catch(() => {})
        .finally(() => detail.done());
    };

    window.addEventListener(
      closeActiveModalEventName,
      handleGlobalCloseActiveModalEvent,
    );
    setTimeout(() => {
      const latestProps = latestRenderRef.current.props;
      if (latestProps.manageHistory !== false && !isUnmountedRef.current) {
        pushHistoryEntry();
      }
    });
    return () => {
      isUnmountedRef.current = true;
      window.removeEventListener(
        closeActiveModalEventName,
        handleGlobalCloseActiveModalEvent,
      );
      leaveOnUnmount();
    };
  }, [
    handleClickDiscard,
    isOnHistoryEntry,
    latestRenderRef,
    leaveOnUnmount,
    pushHistoryEntry,
  ]);

  useLayoutEffect(() => {
    const previousLocation = previousLocationRef.current;
    previousLocationRef.current = location;
    if (manageHistory === false) return;
    if (location.key === previousLocation.key) return;
    if (
      historyEntryKeyRef.current === null &&
      keyBeforeHistoryEntryRef.current !== null &&
      location.key !== keyBeforeHistoryEntryRef.current &&
      location.hash === MODAL_HASH
    ) {
      historyEntryKeyRef.current = location.key;
      return;
    }
    if (isClosingFromGlobalEventRef.current) return;
    const hasLeftHistoryEntry =
      (historyEntryKeyRef.current !== null &&
        location.key === keyBeforeHistoryEntryRef.current) ||
      (previousLocation.hash === MODAL_HASH && location.hash === "");
    if (hasLeftHistoryEntry) {
      historyEntryKeyRef.current = null;
      keyBeforeHistoryEntryRef.current = null;
      handleClickDiscard({} as React.MouseEvent<Element>)
        .catch(() => {})
        .finally(() => setTimeout(restoreHistoryEntryIfStillOpen));
    }
  }, [location, manageHistory, handleClickDiscard, restoreHistoryEntryIfStillOpen]);

  const handleClickSubmit = async (e: React.MouseEvent<Element>): Promise<void> => {
    const submit = submitButtonProps?.onClick;
    if (submit && (await submit(e as React.MouseEvent<HTMLButtonElement>)) === false) {
      return;
    }
    hasSubmittedRef.current = true;
    onSubmitted?.();
  };
  const handleEscapeKeyDown = (e: KeyboardEvent): void => {
    e.preventDefault();
    if (onEscapeKeyDown) {
      onEscapeKeyDown(e);
      return;
    }
    handleClickDiscard({} as React.MouseEvent<Element>).catch(() => {});
  };
  const handleInteractOutside = (e: Event): void => {
    const isOnToast = e.target instanceof Element && e.target.closest("#toast-root");
    if (silentBackground || isOnToast || isTapOnClosedLayer(e)) {
      e.preventDefault();
    }
  };

  return (
    <Dialog.Root
      open
      onOpenChange={(open: boolean) => {
        if (!open) handleClickDiscard({} as React.MouseEvent<Element>).catch(() => {});
      }}
    >
      {manageHistory === false && (
        <DiscardOnBack
          shouldIgnoreBack={() =>
            hasSubmittedRef.current || isClosingFromGlobalEventRef.current
          }
          onBack={() => handleClickDiscard({} as React.MouseEvent<Element>)}
        />
      )}
      <Dialog.Portal container={document.getElementById("modal-root") ?? undefined}>
        <Dialog.Overlay
          className={`${styles.background} ${
            visualLayer === "nested" ? styles.nested_background : ""
          }`}
        />
        <Dialog.Content
          className={`${styles.main} ${layoutToClassName[layout ?? "compact"]} ${
            transparent ? styles.transparent : ""
          } ${visualLayer === "nested" ? styles.nested : ""}`}
          onOpenAutoFocus={onOpenAutoFocus}
          onCloseAutoFocus={returnFocus}
          onEscapeKeyDown={handleEscapeKeyDown}
          onInteractOutside={handleInteractOutside}
          // Radix warns about a dialog without a description unless this is given.
          {...(!description && { "aria-describedby": undefined })}
        >
          <div className={styles.header}>
            {title && (
              <Dialog.Title asChild>
                <div className={styles.header_title}>{title}</div>
              </Dialog.Title>
            )}
            {!title && (
              <VisuallyHidden.Root asChild>
                <Dialog.Title>對話視窗</Dialog.Title>
              </VisuallyHidden.Root>
            )}
            {!noX && (
              <RoundButton aria-label="關閉" size="l" onClick={handleClickDiscard}>
                <Icons.IconXLarge sideLength="16" />
              </RoundButton>
            )}
          </div>
          <div className={styles.body}>
            {description && (
              <Dialog.Description asChild>
                <div className={styles.description}>{description}</div>
              </Dialog.Description>
            )}
            {children}
          </div>
          {!noFooter && (
            <div className={styles.footer}>
              {discardButtonProps && (
                <Button
                  {...discardButtonProps}
                  size="action"
                  onClick={handleClickDiscard}
                />
              )}
              {submitButtonProps && (
                <Button
                  {...submitButtonProps}
                  size="action"
                  onClick={handleClickSubmit}
                />
              )}
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * Turns Back into the discard button without a history entry of the modal's own, so
 * Back reaches the modal first even when the layer below it owns the entry. The
 * router undoes the Back before any layer sees it.
 */
function DiscardOnBack({
  shouldIgnoreBack,
  onBack,
}: {
  shouldIgnoreBack: () => boolean;
  onBack: () => Promise<void>;
}): null {
  const latestRef = useLatestRef({ shouldIgnoreBack, onBack });
  const shouldBlock = useCallback<BlockerFunction>(
    ({ historyAction }) =>
      historyAction === NavigationType.Pop && !latestRef.current.shouldIgnoreBack(),
    [latestRef],
  );
  const blocker = useBlocker(shouldBlock);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    blocker.reset();
    latestRef.current.onBack().catch(() => {});
  }, [blocker, latestRef]);
  return null;
}
