import { screen, within } from "@testing-library/react";

/**
 * The avatar in the settings page's row of the account named `username`: an image,
 * or the default icon without a `src`. The row draws its content beside an empty
 * button that covers the whole row, and only the button is named, so the avatar is
 * looked up in the element that holds both.
 */
export function getSettingsAvatar(username: string): HTMLElement {
  const rowButton = screen.getByRole("button", { name: username });
  const row = rowButton.parentElement;
  if (row === null) throw new Error(`The row of ${username} has no element around it`);
  return within(row).getByRole("presentation", { hidden: true });
}

/**
 * The toasts on the page, as `[role, text]`: the errors (`alert`) first, then the
 * others (`status`). They are read from `#toast-root`, where the toast
 * list renders as `index.html` gives it, which keeps out the offline notice, a
 * `status` of its own. An open dialog hides that element from role queries.
 */
export function getToasts(): [string, string][] {
  const toastRoot = document.getElementById("toast-root");
  if (toastRoot === null) throw new Error("The page has no #toast-root");
  return [
    ...within(toastRoot).queryAllByRole("alert", { hidden: true }),
    ...within(toastRoot).queryAllByRole("status", { hidden: true }),
  ].map((toast) => [toast.getAttribute("role") ?? "", toast.textContent ?? ""]);
}
