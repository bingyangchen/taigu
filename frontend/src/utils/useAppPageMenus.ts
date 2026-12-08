import { type MouseEvent, useLayoutEffect } from "react";

/** The body class under which a long press on a link or an image opens no Safari menu. */
export const APP_PAGE_BODY_CLASS = "app-page";

/**
 * Keeps the browser's link and image menus out of an app page, as in a native app.
 * While the page is mounted, body has APP_PAGE_BODY_CLASS, which covers the page and
 * the modals, bottom sheets, and toasts it renders outside #root. The returned handler
 * goes on the page's root element as `onContextMenu`; events from those modals reach it
 * through the React portal. Text that can be selected, such as a text field, keeps the
 * menu for copying and pasting.
 */
export function useAppPageMenus(): (e: MouseEvent) => void {
  useLayoutEffect(() => {
    document.body.classList.add(APP_PAGE_BODY_CLASS);
    return () => document.body.classList.remove(APP_PAGE_BODY_CLASS);
  }, []);
  return preventMenuOutsideSelectableText;
}

function preventMenuOutsideSelectableText(e: MouseEvent): void {
  if (e.target instanceof Element && isSelectable(e.target)) return;
  e.preventDefault();
}

function isSelectable(element: Element): boolean {
  const style = getComputedStyle(element);
  return (style.userSelect || style.webkitUserSelect) !== "none";
}
