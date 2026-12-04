import { RefObject, useEffect } from "react";

// A finger moving less than this is a tap, not a scroll.
const DRAG_MIN_DISTANCE = 10;

// iOS moves the caret when the finger is held this long on a field before moving.
const LONG_PRESS_MIN_DURATION = 500;

function getFocusedTextEntry(container: HTMLElement): HTMLElement | null {
  const focused = document.activeElement;
  return focused instanceof HTMLElement &&
    focused.matches("input, textarea") &&
    container.contains(focused)
    ? focused
    : null;
}

/**
 * While a text field inside `containerRef` has the focus, closes the on-screen
 * keyboard once the user drags the page, the way a native list does. Otherwise a
 * phone keeps the keyboard up while the page scrolls under it, and whatever is fixed
 * to the bottom of the page rides up on top of the keyboard.
 *
 * A drag is left alone when it starts after a long press on the focused field, which
 * moves the caret, or on another part of the element marked `data-keyboard-field`
 * that holds the focused field, such as its clear button or its suggestion list,
 * which closes when the field loses the focus.
 */
export function useDismissKeyboardOnDrag(
  containerRef: RefObject<HTMLElement | null>,
  isEnabled = true,
): void {
  useEffect(() => {
    const container = containerRef.current;
    if (!isEnabled || !container) return;
    let drag: {
      field: HTMLElement;
      startY: number;
      startTime: number;
      isOnField: boolean;
    } | null = null;

    const handleTouchStart = (event: TouchEvent): void => {
      const field = getFocusedTextEntry(container);
      const target = event.target as Node;
      const touch = event.touches[0];
      const isOnField = Boolean(field?.contains(target));
      const isOnOtherFieldPart =
        !isOnField &&
        Boolean(field?.closest("[data-keyboard-field]")?.contains(target));
      drag =
        field && touch && !isOnOtherFieldPart
          ? { field, startY: touch.clientY, startTime: Date.now(), isOnField }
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
      const { field } = drag;
      drag = null;
      if (!isMovingCaret) field.blur();
    };

    // Listens only while a field in the container has the focus, so a container
    // that is not being typed in does not handle every touch on the page.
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
