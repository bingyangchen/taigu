import { fireEvent, render, screen } from "@testing-library/react";
import { createPortal } from "react-dom";
import { afterEach, beforeEach, expect, test } from "vitest";

import { APP_PAGE_BODY_CLASS, useAppPageMenus } from "./useAppPageMenus";

// The same selection rules as _global.scss, which the tests do not load.
let globalStyle: HTMLStyleElement;
let modalRoot: HTMLDivElement;

beforeEach(() => {
  globalStyle = document.createElement("style");
  globalStyle.textContent = `
    * { user-select: none; }
    input, textarea, .selectable { user-select: text; }
  `;
  document.head.append(globalStyle);
  modalRoot = document.createElement("div");
  document.body.append(modalRoot);
});

afterEach(() => {
  globalStyle.remove();
  modalRoot.remove();
});

function AppPage() {
  useAppPageMenus();
  return (
    <main>
      <a href="/handling-fee">費用與稅</a>
      <span className="selectable">user@example.com</span>
      {createPortal(
        <div role="dialog">
          <button type="button">確認</button>
          <input aria-label="備註" />
        </div>,
        modalRoot,
      )}
    </main>
  );
}

test("puts the class on body and cancels menus only while the page is mounted", () => {
  const { unmount } = render(<AppPage />);
  expect(document.body.classList.contains(APP_PAGE_BODY_CLASS)).toBe(true);
  unmount();
  expect(document.body.classList.contains(APP_PAGE_BODY_CLASS)).toBe(false);
  expect(fireEvent.contextMenu(modalRoot)).toBe(true);
});

test("cancels the context menu on the page and its portals, except on selectable text", () => {
  render(<AppPage />);

  // fireEvent returns false when a handler cancels the event.
  expect(fireEvent.contextMenu(screen.getByRole("link"))).toBe(false);
  expect(fireEvent.contextMenu(modalRoot)).toBe(false);
  expect(fireEvent.contextMenu(screen.getByRole("button"))).toBe(false);
  expect(fireEvent.contextMenu(screen.getByText("user@example.com"))).toBe(true);
  expect(fireEvent.contextMenu(screen.getByRole("textbox"))).toBe(true);
});
