import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React, { useState } from "react";
import {
  MemoryRouter,
  type NavigateFunction,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { expect, test, vi } from "vitest";

import BottomSheet from "./BottomSheet";

const user = userEvent.setup();

let navigate: NavigateFunction = () => {};
let currentHash = "";
let currentPathname = "";

function LocationCapture(): null {
  navigate = useNavigate();
  const location = useLocation();
  currentHash = location.hash;
  currentPathname = location.pathname;
  return null;
}

function SheetWithButtons(): React.ReactElement {
  const [isOpen, setIsOpen] = useState(true);
  const [hashAfterClose, setHashAfterClose] = useState<string | null>(null);
  return (
    <>
      <LocationCapture />
      {hashAfterClose !== null && <p>關閉後的網址片段：{hashAfterClose || "無"}</p>}
      {isOpen && (
        <BottomSheet onClickBackground={() => setIsOpen(false)}>
          {(close) => (
            <>
              <button type="button" onClick={() => setIsOpen(false)}>
                捨棄
              </button>
              <button
                type="button"
                onClick={() => close(() => setHashAfterClose(currentHash))}
              >
                編輯
              </button>
            </>
          )}
        </BottomSheet>
      )}
    </>
  );
}

async function openSheet(): Promise<void> {
  render(
    // An entry below the stock page shows whether the sheet goes back one entry too many.
    <MemoryRouter initialEntries={["/market", "/market/2330"]} initialIndex={1}>
      <SheetWithButtons />
    </MemoryRouter>,
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve));
  });
  expect(currentHash).toBe("#!");
}

test("removes its history entry when a caller closes it from a button", async () => {
  await openSheet();
  await user.click(screen.getByRole("button", { name: "捨棄" }));
  await waitFor(() => expect(currentHash).toBe(""));
  expect(currentPathname).toBe("/market/2330");
});

/**
 * Picking 「繼續編輯」 in a dialog over the sheet closes that dialog before Radix,
 * which on touch waits for the click after a tap, decides whether the tap was outside
 * the sheet. Taking it as outside would close the sheet or ask 「捨棄變更？」 again.
 */
test("stays open after a tap on a dialog that the tap closed", async () => {
  await openSheet();
  const buttonOfClosedDialog = document.createElement("button");
  document.body.append(buttonOfClosedDialog);
  fireEvent.pointerDown(buttonOfClosedDialog, { pointerType: "touch" });
  buttonOfClosedDialog.remove();
  fireEvent.click(document);

  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve));
  });
  expect(screen.getByRole("button", { name: "捨棄" })).toBeInTheDocument();
  expect(currentHash).toBe("#!");
});

test("Escape closes the sheet and removes its history entry", async () => {
  await openSheet();
  await user.keyboard("{Escape}");
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "捨棄" })).not.toBeInTheDocument(),
  );
  expect(currentHash).toBe("");
  expect(currentPathname).toBe("/market/2330");
});

test("runs the action after its history entry is gone", async () => {
  await openSheet();
  await user.click(screen.getByRole("button", { name: "編輯" }));
  expect(await screen.findByText("關閉後的網址片段：無")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "捨棄" })).not.toBeInTheDocument();
  expect(currentPathname).toBe("/market/2330");
});

test("Back closes the sheet", async () => {
  await openSheet();
  act(() => navigate(-1));
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "捨棄" })).not.toBeInTheDocument(),
  );
  expect(currentHash).toBe("");
  expect(currentPathname).toBe("/market/2330");
});

function SheetThatOpensAnotherSheet(): React.ReactElement {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setIsMenuOpen(true)}>
        開啟選單
      </button>
      {isMenuOpen && (
        <BottomSheet onClickBackground={() => setIsMenuOpen(false)}>
          {(close) => (
            <button type="button" onClick={() => close(() => setIsConfirmOpen(true))}>
              刪除
            </button>
          )}
        </BottomSheet>
      )}
      {isConfirmOpen && (
        <BottomSheet onClickBackground={() => setIsConfirmOpen(false)}>
          <button type="button" onClick={() => setIsConfirmOpen(false)}>
            取消
          </button>
        </BottomSheet>
      )}
    </>
  );
}

/**
 * A keyboard user who opens a confirmation from a sheet continues from the control
 * that opened the sheet, which is still on the page, rather than from the top of it.
 */
test("returns focus to the sheet's opener after a dialog the sheet opened closes", async () => {
  render(
    <MemoryRouter initialEntries={["/records"]}>
      <SheetThatOpensAnotherSheet />
    </MemoryRouter>,
  );
  const opener = screen.getByRole("button", { name: "開啟選單" });
  await user.click(opener);
  await user.click(await screen.findByRole("button", { name: "刪除" }));
  await user.click(await screen.findByRole("button", { name: "取消" }));

  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "取消" })).not.toBeInTheDocument(),
  );
  await waitFor(() => expect(opener).toHaveFocus());
});

/**
 * iOS Safari scrolls the page to an opener taller than the screen when it takes focus,
 * so the list behind a closed sheet would move.
 */
test("returns focus to the sheet's opener without scrolling the page", async () => {
  render(
    <MemoryRouter initialEntries={["/records"]}>
      <SheetThatOpensAnotherSheet />
    </MemoryRouter>,
  );
  const opener = screen.getByRole("button", { name: "開啟選單" });
  vi.spyOn(opener, "getBoundingClientRect").mockReturnValue(
    DOMRect.fromRect({ x: 0, y: -200, width: 390, height: 2000 }),
  );
  await user.click(opener);
  await user.click(await screen.findByRole("button", { name: "刪除" }));
  const focus = vi.spyOn(HTMLElement.prototype, "focus");
  await user.click(await screen.findByRole("button", { name: "取消" }));

  await waitFor(() => expect(opener).toHaveFocus());
  const openerCall = focus.mock.contexts.lastIndexOf(opener);
  expect(focus.mock.calls[openerCall]).toEqual([{ preventScroll: true }]);
});

/** A keyboard user sees where focus went, even when the opener has moved off screen. */
test("scrolls the sheet's opener into view when it is off screen", async () => {
  render(
    <MemoryRouter initialEntries={["/records"]}>
      <SheetThatOpensAnotherSheet />
    </MemoryRouter>,
  );
  const opener = screen.getByRole("button", { name: "開啟選單" });
  vi.spyOn(opener, "getBoundingClientRect").mockReturnValue(
    DOMRect.fromRect({ x: 0, y: window.innerHeight + 100, width: 390, height: 60 }),
  );
  await user.click(opener);
  await user.click(await screen.findByRole("button", { name: "刪除" }));
  const focus = vi.spyOn(HTMLElement.prototype, "focus");
  await user.click(await screen.findByRole("button", { name: "取消" }));

  await waitFor(() => expect(opener).toHaveFocus());
  const openerCall = focus.mock.contexts.lastIndexOf(opener);
  expect(focus.mock.calls[openerCall]).toEqual([{ preventScroll: false }]);
});

test("scrolls the sheet's opener into view when its scrolled list hides it", async () => {
  render(
    <MemoryRouter initialEntries={["/records"]}>
      <SheetThatOpensAnotherSheet />
    </MemoryRouter>,
  );
  const opener = screen.getByRole("button", { name: "開啟選單" });
  const list = opener.parentElement as HTMLElement;
  list.style.overflowY = "auto";
  // The opener is in the window but above the part of the list that shows.
  vi.spyOn(list, "getBoundingClientRect").mockReturnValue(
    DOMRect.fromRect({ x: 0, y: 300, width: 390, height: 400 }),
  );
  vi.spyOn(opener, "getBoundingClientRect").mockReturnValue(
    DOMRect.fromRect({ x: 0, y: 100, width: 390, height: 60 }),
  );
  await user.click(opener);
  await user.click(await screen.findByRole("button", { name: "刪除" }));
  const focus = vi.spyOn(HTMLElement.prototype, "focus");
  await user.click(await screen.findByRole("button", { name: "取消" }));

  await waitFor(() => expect(opener).toHaveFocus());
  const openerCall = focus.mock.contexts.lastIndexOf(opener);
  expect(focus.mock.calls[openerCall]).toEqual([{ preventScroll: false }]);
});

/** Real touch events carry both lists, which the sheet's scroll lock also reads. */
function makeTouchInit(
  clientX: number,
  clientY: number,
): { touches: Touch[]; changedTouches: Touch[] } {
  const touch = { clientX, clientY } as Touch;
  return { touches: [touch], changedTouches: [touch] };
}

function renderSheetWithField(): HTMLTextAreaElement {
  render(
    <MemoryRouter>
      <BottomSheet
        onClickBackground={() => {}}
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <textarea aria-label="筆記" defaultValue="長期持有" />
      </BottomSheet>
    </MemoryRouter>,
  );
  return screen.getByRole("textbox", { name: "筆記" });
}

/**
 * Safari scrolls the page to show a field that a tap focuses, which makes the page
 * behind the sheet jump while the keyboard opens; a field focused with
 * `preventScroll` leaves the page where it was.
 */
test("focuses a tapped field without scrolling the page", () => {
  const field = renderSheetWithField();
  const focus = vi.spyOn(field, "focus");

  fireEvent.touchStart(field, makeTouchInit(40, 600));
  const isDefaultKept = fireEvent.touchEnd(field, makeTouchInit(42, 602));

  expect(isDefaultKept).toBe(false);
  expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  expect(field).toHaveFocus();
  // jsdom lacks `caretPositionFromPoint`, so the caret goes to the end of the text.
  expect(field.selectionStart).toBe(field.value.length);
});

/** Dragging across the field scrolls or moves the sheet and must not open the keyboard. */
test("leaves a dragged field unfocused", () => {
  const field = renderSheetWithField();

  fireEvent.touchStart(field, makeTouchInit(40, 600));
  const isDefaultKept = fireEvent.touchEnd(field, makeTouchInit(40, 560));

  expect(isDefaultKept).toBe(true);
  expect(field).not.toHaveFocus();
});
