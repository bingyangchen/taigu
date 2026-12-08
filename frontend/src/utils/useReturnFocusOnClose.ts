import { useCallback, useState } from "react";

/**
 * Radix returns focus only to a `Dialog.Trigger`, and Taigu's dialogs open from state
 * instead, so without this focus falls to the page body when one closes. Call it in a
 * component that mounts when the dialog opens, and pass the result as
 * `Dialog.Content`'s `onCloseAutoFocus`: it returns focus to the element that had
 * focus when the dialog mounted.
 */
export function useReturnFocusOnClose(): (event: Event) => void {
  // Read on the first render, before a field with `autoFocus` inside the dialog takes
  // focus.
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement ? document.activeElement : null,
  );
  return useCallback(
    (event: Event) => {
      event.preventDefault();
      // iOS Safari scrolls the page to an element taller than the screen when it takes
      // focus, which would move the list behind the dialog.
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    },
    [opener],
  );
}
