import { useLayoutEffect } from "react";

/** The body class under which a long press on a link or an image opens no Safari menu. */
export const APP_PAGE_BODY_CLASS = "app-page";

/**
 * Keeps the browser's link and image menus out of an app page, as in a native app.
 * While the page is mounted, body has APP_PAGE_BODY_CLASS and the document cancels
 * `contextmenu`, so both cover the page and the modals, bottom sheets, and toasts it
 * renders outside #root. Text that can be selected, such as a text field, keeps the
 * menu for copying and pasting. Body and the document, not each link or the page's
 * root, so links added later are covered too, and so are elements outside the page's
 * root, such as the admin console's offline notice and its permission-check screens.
 *
 * Only app pages (Main, settings, and the admin console) call this. Their links are
 * controls, such as cards and navigation items, where a long press or a right click
 * should not bring up the browser's link menu, and a Cmd or Ctrl click still opens a
 * new tab. The welcome page, the login page, the legal pages, and the not-found page
 * keep the browser's menus, because their links are ordinary web links whose URL or
 * email a visitor may want to copy.
 */
export function useAppPageMenus(): void {
  useLayoutEffect(() => {
    document.body.classList.add(APP_PAGE_BODY_CLASS);
    document.addEventListener("contextmenu", preventMenuOutsideSelectableText);
    return () => {
      document.body.classList.remove(APP_PAGE_BODY_CLASS);
      document.removeEventListener("contextmenu", preventMenuOutsideSelectableText);
    };
  }, []);
}

function preventMenuOutsideSelectableText(e: MouseEvent): void {
  if (e.target instanceof Element && isSelectable(e.target)) return;
  e.preventDefault();
}

function isSelectable(element: Element): boolean {
  const style = getComputedStyle(element);
  return (style.userSelect || style.webkitUserSelect) !== "none";
}
