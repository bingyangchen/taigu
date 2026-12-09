import { RefObject, useEffect } from "react";

import { isTextField } from "./keyboard";
import { DRAG_MIN_DISTANCE, LONG_PRESS_MIN_DURATION } from "./touch";

function getFocusedTextField(container: HTMLElement): HTMLElement | null {
  const focused = document.activeElement;
  return isTextField(focused) && container.contains(focused) ? focused : null;
}

/**
 * While a text field inside `containerRef` has the focus, closes the on-screen
 * keyboard once the user drags the page, the way a native list does.
 *
 * iOS leaves the keyboard open during a drag: on the iOS 26.2 simulator's home-screen
 * web app, the page scrolled above the keyboard and carried the bottom
 * navigation bar and the speed dial up with it. Hiding those bars while the keyboard
 * is open would still leave the page scrolling above the keyboard, and iOS supports
 * neither the viewport's `interactive-widget` nor the VirtualKeyboard API that could
 * keep the layout clear of it.
 *
 * A drag is left alone when it starts after a long press on the focused field, which
 * moves the caret, or on another part of the element marked `data-keyboard-field`
 * that holds the focused field, such as its clear button or its suggestion list,
 * which closes when the field loses the focus. On the iOS 26.2 simulator's Safari,
 * a drag on the trade record editor's 「最近記過」 list scrolled the list and
 * kept the keyboard, and a drag after a long press on 「成交股數」 kept the keyboard.
 */
export function useDismissKeyboardOnDrag(
  containerRef: RefObject<HTMLElement | null>,
  isEnabled = true,
): void {
  useEffect(() => {
    const container = containerRef.current;
    if (!isEnabled || !container) return;
    let drag: {
      textField: HTMLElement;
      startY: number;
      startTime: number;
      isOnField: boolean;
    } | null = null;

    const handleTouchStart = (event: TouchEvent): void => {
      const textField = getFocusedTextField(container);
      const target = event.target as Node;
      const touch = event.touches[0];
      const isOnField = Boolean(textField?.contains(target));
      const isOnOtherFieldPart =
        !isOnField &&
        Boolean(textField?.closest("[data-keyboard-field]")?.contains(target));
      drag =
        textField && touch && !isOnOtherFieldPart
          ? { textField, startY: touch.clientY, startTime: Date.now(), isOnField }
          : null;
    };
    const handleTouchMove = (event: TouchEvent): void => {
      const touch = event.touches[0];
      if (
        !drag ||
        !touch ||
        Math.abs(touch.clientY - drag.startY) < DRAG_MIN_DISTANCE
      ) {
        return;
      }
      const isMovingCaret =
        drag.isOnField && Date.now() - drag.startTime >= LONG_PRESS_MIN_DURATION;
      const { textField } = drag;
      drag = null;
      if (!isMovingCaret) textField.blur();
    };

    // Listens only while something in the container has the focus, so a container
    // the user is not in does not handle every touch on the page; a touch while a
    // button has the focus starts no drag.
    const startListening = (): void => {
      document.addEventListener("touchstart", handleTouchStart, { passive: true });
      document.addEventListener("touchmove", handleTouchMove, { passive: true });
    };
    const stopListening = (): void => {
      document.removeEventListener("touchstart", handleTouchStart);
      document.removeEventListener("touchmove", handleTouchMove);
      drag = null;
    };
    container.addEventListener("focusin", startListening);
    container.addEventListener("focusout", stopListening);
    if (container.contains(document.activeElement)) startListening();
    return () => {
      container.removeEventListener("focusin", startListening);
      container.removeEventListener("focusout", stopListening);
      stopListening();
    };
  }, [containerRef, isEnabled]);
}
