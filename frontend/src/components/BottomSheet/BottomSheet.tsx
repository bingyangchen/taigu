import * as Dialog from "@radix-ui/react-dialog";
import * as VisuallyHidden from "@radix-ui/react-visually-hidden";
import React, {
  MouseEvent,
  MouseEventHandler,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { useHoldReloadWhileFilling } from "../../utils/appUpdate";
import { isTapOnClosedLayer } from "../../utils/modal";
import { BOTTOM_SHEET_HASH } from "../../utils/router";
import { DRAG_MIN_DISTANCE, LONG_PRESS_MIN_DURATION } from "../../utils/touch";
import { useKeyboardViewport } from "../../utils/useKeyboardViewport";
import { useLatestRef } from "../../utils/useLatestRef";
import { useReturnFocusOnClose } from "../../utils/useReturnFocusOnClose";
import styles from "./BottomSheet.module.scss";

/** Closes the sheet; `afterClose` runs once the sheet's history entry is gone. */
export type CloseBottomSheet = (afterClose?: () => void) => void;

interface Props {
  /**
   * A function child gets `close`. Use it for a button in the sheet that goes on to
   * change the URL or open a modal, which must wait for the sheet's history entry to
   * be popped first.
   */
  children?: React.ReactNode | ((close: CloseBottomSheet) => React.ReactNode);
  onClickBackground: MouseEventHandler;

  /**
   * While given, the user's own ways to close the sheet (tapping outside it, swiping
   * it down, Escape and Back) run this instead and leave the sheet open, such as for
   * an editor that asks 「捨棄變更？」 first.
   *
   * `Modal` instead lets its close handler decide and pushes its history entry again
   * if it is still open. The sheet cannot: a swipe slides it away before it closes,
   * so it has to know before the swipe ends whether to slide back.
   */
  onBlockedClose?: () => void;

  canMaximize?: boolean;

  /**
   * Replaces the default focus on opening, which goes to the first field or button
   * without scrolling the page. Use this rather than a field's `autoFocus`, which
   * lets iOS scroll the page behind the sheet.
   */
  onOpenAutoFocus?: (_event: Event) => void;

  /** The name of the sheet's dialog, which the sheet does not show. */
  title?: string;
}

interface TouchState {
  touchStartY: number | null;
  touchEndY: number | null;
  touchDiffY: number | null;
  isMaximized: boolean;
}

// How far below the top of the visible area a maximized sheet starts.
const MAXIMIZED_TOP = 20;

const MAXIMIZE_THRESHOLD = 100;
const MINIMIZE_THRESHOLD = 100;
const TRANSITION_DURATION = 150;

// The share of the visible area that an unmaximized sheet takes at most.
const MAX_HEIGHT_RATIO = 0.618;

// The share of its own height that the sheet is swiped down by to close it.
const CLOSE_SWIPE_RATIO = 0.382;

export default function BottomSheet({
  children,
  onClickBackground,
  onBlockedClose,
  canMaximize,
  onOpenAutoFocus,
  title = "操作選單",
}: Props) {
  const location = useLocation();
  const navigate = useNavigate();
  const returnFocus = useReturnFocusOnClose();
  useHoldReloadWhileFilling();
  const [touchState, setTouchState] = useState<TouchState>({
    touchStartY: null,
    touchEndY: null,
    touchDiffY: null,
    isMaximized: false,
  });
  const [initialMainHeight, setInitialMainHeight] = useState(0);
  const mainRef = useRef<HTMLDivElement>(null);
  const tapStartRef = useRef<{ x: number; y: number; timeStamp: number } | null>(null);
  const isClosingRef = useRef(false);

  // Runs once the sheet has returned focus, so a dialog it opens records the sheet's
  // opener as its own, not a button inside the closing sheet.
  const afterCloseRef = useRef<(() => void) | null>(null);
  const timerIdsRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  // The sheet pushes a BOTTOM_SHEET_HASH entry when it opens and pops it when it closes, so that
  // Back closes the sheet instead of leaving the page.
  const keyBeforePushRef = useRef<string | null>(null);
  const isPushingHistoryEntryRef = useRef(false);
  const historyEntryKeyRef = useRef<string | null>(null);
  const isPoppingHistoryEntryRef = useRef(false);
  const finishAfterPopRef = useRef<(() => void) | null>(null);
  const latestRenderRef = useLatestRef({
    location,
    navigate,
    onClickBackground,
    onBlockedClose,
  });
  const keyboardViewport = useKeyboardViewport(true);

  const setTimer = useCallback((callback: () => void, delay?: number): void => {
    timerIdsRef.current.push(setTimeout(callback, delay));
  }, []);

  const popHistoryEntry = useCallback(
    (finish: () => void): void => {
      finishAfterPopRef.current = finish;
      isPoppingHistoryEntryRef.current = true;
      latestRenderRef.current.navigate(-1);
    },
    [latestRenderRef],
  );

  const close = useCallback<CloseBottomSheet>(
    (afterClose) => {
      if (isClosingRef.current) return;
      isClosingRef.current = true;
      const finish = (): void => {
        afterCloseRef.current = afterClose ?? null;
        latestRenderRef.current.onClickBackground({} as MouseEvent);
      };
      if (isPushingHistoryEntryRef.current) {
        // The pop waits until the pushed entry lands.
        finishAfterPopRef.current = finish;
      } else if (
        historyEntryKeyRef.current !== null &&
        latestRenderRef.current.location.key === historyEntryKeyRef.current
      ) {
        popHistoryEntry(finish);
      } else {
        finish();
      }
    },
    [latestRenderRef, popHistoryEntry],
  );

  const pushHistoryEntry = useCallback((): void => {
    const { location: latestLocation, navigate: latestNavigate } =
      latestRenderRef.current;
    keyBeforePushRef.current = latestLocation.key;
    isPushingHistoryEntryRef.current = true;

    // Main goes back again when two adjacent entries share a URL and state, which
    // would pop this entry as soon as it lands on a URL that already ends in BOTTOM_SHEET_HASH.
    latestNavigate(
      { search: latestLocation.search, hash: BOTTOM_SHEET_HASH },
      { state: { bottomSheetHistoryEntry: true } },
    );
  }, [latestRenderRef]);

  /** Returns whether the sheet stays open. */
  const requestClose = useCallback((): boolean => {
    const latestOnBlockedClose = latestRenderRef.current.onBlockedClose;
    if (latestOnBlockedClose) latestOnBlockedClose();
    else close();
    return Boolean(latestOnBlockedClose);
  }, [close, latestRenderRef]);

  /** Pops the sheet's entry when a caller unmounts the sheet without `close`. */
  const leaveOnUnmount = useCallback((): void => {
    isClosingRef.current = true;
    timerIdsRef.current.forEach((timerId) => clearTimeout(timerId));
    const { location: latestLocation, navigate: latestNavigate } =
      latestRenderRef.current;
    const isOnHistoryEntry =
      isPushingHistoryEntryRef.current ||
      (historyEntryKeyRef.current !== null &&
        latestLocation.key === historyEntryKeyRef.current);
    if (isOnHistoryEntry && !isPoppingHistoryEntryRef.current) latestNavigate(-1);
  }, [latestRenderRef]);

  useLayoutEffect(() => {
    // A remount, as under StrictMode, starts over after `leaveOnUnmount`.
    isClosingRef.current = false;
    timerIdsRef.current = [];
    setTimer(pushHistoryEntry);
    setInitialMainHeight(mainRef.current?.clientHeight ?? 0);
    return leaveOnUnmount;
  }, [leaveOnUnmount, pushHistoryEntry, setTimer]);

  useLayoutEffect(() => {
    if (isPushingHistoryEntryRef.current) {
      if (
        location.hash !== BOTTOM_SHEET_HASH ||
        location.key === keyBeforePushRef.current
      ) {
        return;
      }
      isPushingHistoryEntryRef.current = false;
      historyEntryKeyRef.current = location.key;
      const finishAfterPop = finishAfterPopRef.current;
      if (finishAfterPop) popHistoryEntry(finishAfterPop);
      return;
    }
    if (
      historyEntryKeyRef.current === null ||
      location.key === historyEntryKeyRef.current
    ) {
      return;
    }

    // The entry is gone: popped by `close`, or by Back, which closes the sheet.
    historyEntryKeyRef.current = null;
    isPoppingHistoryEntryRef.current = false;
    const finishAfterPop = finishAfterPopRef.current;
    finishAfterPopRef.current = null;
    if (finishAfterPop) {
      finishAfterPop();
      return;
    }
    const staysOpen = requestClose();
    if (staysOpen) pushHistoryEntry();
  }, [
    location.hash,
    location.key,
    requestClose,
    latestRenderRef,
    popHistoryEntry,
    pushHistoryEntry,
  ]);

  const recordTapStart = (event: React.TouchEvent): void => {
    const touch = event.touches[0];
    tapStartRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      timeStamp: event.timeStamp,
    };
  };

  // Safari scrolls the page when a tap focuses a field, to bring the field above the
  // keyboard, which moves the page behind the sheet although the sheet already rides
  // on the keyboard. Focusing the field here instead, with `preventScroll`, leaves the
  // page in place. Safari on the iOS 26.2 simulator scrolled the
  // same distance even after a `focus` handler moved the field to the top of the
  // screen, so the scroll does not depend on where the field is, and scrolling the
  // page back afterward would let the user see it jump.
  const focusTappedFieldInPlace = (event: React.TouchEvent): void => {
    const field = event.target;
    const tapStart = tapStartRef.current;
    const touch = event.changedTouches[0];
    if (
      !(field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) ||
      // Only fields whose caret a tap places; a date field opens a picker instead, and
      // a checkbox or a button has no caret.
      field.selectionStart === null ||
      field === document.activeElement ||
      !tapStart ||
      event.timeStamp - tapStart.timeStamp >= LONG_PRESS_MIN_DURATION ||
      Math.hypot(touch.clientX - tapStart.x, touch.clientY - tapStart.y) >=
        DRAG_MIN_DISTANCE
    ) {
      return;
    }
    event.preventDefault();
    field.focus({ preventScroll: true });
    const caretOffset = getCaretOffsetAt(field, touch.clientX, touch.clientY);
    field.setSelectionRange(caretOffset, caretOffset);
  };

  const isTouchingAndMoving =
    touchState.touchDiffY !== null && touchState.touchEndY !== null;
  const isTransitioning =
    touchState.touchDiffY === null && touchState.touchEndY !== null;

  const viewportAboveKeyboard = isTouchingAndMoving ? null : keyboardViewport;

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>): void => {
    // Any touch on the sheet's top puts the keyboard away, a tap included, as dragging
    // a native sheet does.
    if (keyboardViewport && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const touch = e.touches[0];
    setTouchState((previous) => ({ ...previous, touchStartY: touch.clientY }));
  };
  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>): void => {
    const touch = e.changedTouches[0];
    setTouchState((previous) => ({
      ...previous,
      touchDiffY: touch.clientY - (previous.touchStartY ?? 0),
      touchEndY: touch.clientY,
    }));
  };
  const handleTouchEnd = (): void => {
    const touchDiffY = touchState.touchDiffY ?? 0;
    const isSwipedToClose = touchDiffY > initialMainHeight * CLOSE_SWIPE_RATIO;
    const viewportHeight = getViewportHeight();
    let touchEndY: number | null = touchState.touchEndY;
    let isMaximized = touchState.isMaximized;
    if (!touchState.isMaximized) {
      if (canMaximize && -touchDiffY > MAXIMIZE_THRESHOLD) {
        touchEndY = MAXIMIZED_TOP;
        isMaximized = true;
      } else if (isSwipedToClose && !onBlockedClose) {
        touchEndY = viewportHeight;
        setTimer(() => close(), TRANSITION_DURATION);
      } else {
        if (isSwipedToClose) onBlockedClose?.();
        touchEndY = viewportHeight - initialMainHeight;
        setTimer(
          () => setTouchState((previous) => ({ ...previous, touchEndY: null })),
          TRANSITION_DURATION,
        );
      }
    } else if (touchDiffY > MINIMIZE_THRESHOLD) {
      touchEndY = viewportHeight - initialMainHeight;
      setTimer(
        () =>
          setTouchState((previous) => ({
            ...previous,
            touchEndY: null,
            isMaximized: false,
          })),
        TRANSITION_DURATION,
      );
    } else {
      touchEndY = MAXIMIZED_TOP;
    }
    setTouchState((previous) => ({
      ...previous,
      touchEndY,
      isMaximized,
      touchDiffY: null,
    }));
  };

  return (
    <Dialog.Root
      open
      onOpenChange={(open: boolean) => {
        if (!open) requestClose();
      }}
    >
      <Dialog.Portal container={document.getElementById("modal-root") ?? undefined}>
        <Dialog.Overlay
          className={styles.background}
          style={
            keyboardViewport
              ? { top: keyboardViewport.offsetTop, height: keyboardViewport.height }
              : undefined
          }
        />
        <Dialog.Content
          onOpenAutoFocus={onOpenAutoFocus}
          onTouchStartCapture={recordTapStart}
          onTouchEndCapture={focusTappedFieldInPlace}
          onPointerDownOutside={(event) => {
            if (isTapOnClosedLayer(event)) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            returnFocus(event);
            afterCloseRef.current?.();
          }}
          ref={mainRef}
          className={`${styles.main} ${viewportAboveKeyboard ? styles.keyboard_viewport : ""}`}
          // Radix warns about a dialog without a description unless this is given.
          aria-describedby={undefined}
          style={{
            top: viewportAboveKeyboard
              ? `${viewportAboveKeyboard.offsetTop + viewportAboveKeyboard.height}px`
              : isTouchingAndMoving || isTransitioning
                ? `${touchState.touchEndY}px`
                : undefined,
            transitionDuration: isTouchingAndMoving
              ? "0ms"
              : `${TRANSITION_DURATION}ms`,
            maxHeight: viewportAboveKeyboard
              ? `${viewportAboveKeyboard.height - MAXIMIZED_TOP}px`
              : touchState.isMaximized || isTouchingAndMoving || isTransitioning
                ? "unset"
                : // Android Chrome lays the keyboard over the page (see `index.tsx`).
                  `min(${getViewportHeight() * MAX_HEIGHT_RATIO}px, calc(100dvh - env(keyboard-inset-height, 0px) - ${MAXIMIZED_TOP}px))`,
          }}
        >
          <VisuallyHidden.Root asChild>
            <Dialog.Title>{title}</Dialog.Title>
          </VisuallyHidden.Root>
          <div
            className={styles.header}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
          />
          <div className={styles.body}>
            {typeof children === "function" ? children(close) : children}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function getCaretOffsetAt(
  field: HTMLTextAreaElement | HTMLInputElement,
  x: number,
  y: number,
): number {
  // Without `caretPositionFromPoint`, the end of the text is where typing most
  // likely continues.
  const caret = (
    document as {
      caretPositionFromPoint?: (
        _x: number,
        _y: number,
      ) => { offsetNode: Node; offset: number } | null;
    }
  ).caretPositionFromPoint?.(x, y);
  return caret?.offsetNode === field ? caret.offset : field.value.length;
}

function getViewportHeight(): number {
  return window.visualViewport?.height ?? window.innerHeight;
}
