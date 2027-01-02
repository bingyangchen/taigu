import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  MemoryRouter,
  type NavigateFunction,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { beforeEach, expect, test, vi } from "vitest";

import { endAnimation } from "../../testing/animation";
import {
  getCurrentLocation,
  getCurrentPath,
  pressBack,
  renderInBrowserRouter,
} from "../../testing/router";
import { mockViewport, PHONE_PORTRAIT } from "../../testing/viewport";
import SpeedDial from "./SpeedDial";

const user = userEvent.setup();

beforeEach(() => mockViewport(PHONE_PORTRAIT));

let navigate: NavigateFunction = () => {};
let currentPath = "";
let currentHash = "";

function RouterCapture(): null {
  navigate = useNavigate();
  ({ pathname: currentPath, hash: currentHash } = useLocation());
  return null;
}

function renderSpeedDial(): void {
  render(
    <MemoryRouter initialEntries={["/records"]}>
      <RouterCapture />
      <SpeedDial />
    </MemoryRouter>,
  );
}

const trigger = (): HTMLElement => screen.getByRole("button", { name: "新增或搜尋" });

test("closing the menu by going back moves focus from an option to the trigger", async () => {
  // The closed menu's options are transparent, so focus left on one of them would be
  // on a control the keyboard user cannot see.
  renderSpeedDial();
  await user.click(trigger());
  expect(currentHash).toBe("#@");
  screen.getByRole("button", { name: "搜尋" }).focus();

  act(() => navigate(-1));

  expect(currentHash).toBe("");
  expect(trigger()).toHaveFocus();
  expect(trigger()).toHaveAttribute("aria-expanded", "false");
});

test("closing the menu by going back leaves focus elsewhere alone", async () => {
  renderSpeedDial();
  await user.click(trigger());
  const outside = document.createElement("button");
  document.body.append(outside);
  try {
    outside.focus();

    act(() => navigate(-1));

    expect(currentHash).toBe("");
    expect(outside).toHaveFocus();
  } finally {
    outside.remove();
  }
});

test("Escape closes the open menu and moves focus to the trigger", async () => {
  renderSpeedDial();
  await user.click(trigger());

  // With focus outside the options, only the Escape handler can move it.
  (document.activeElement as HTMLElement).blur();

  await user.keyboard("{Escape}");

  expect(currentHash).toBe("");
  expect(trigger()).toHaveFocus();
});

test("the open menu locks the page's scroll until it closes", async () => {
  // The backdrop dims a page the user cannot act on, so dragging over it must not
  // scroll that page, as with every other overlay.
  renderSpeedDial();
  expect(document.body).not.toHaveAttribute("data-scroll-locked");

  await user.click(trigger());
  expect(document.body).toHaveAttribute("data-scroll-locked");

  await user.click(trigger());
  expect(currentHash).toBe("");
  expect(document.body).not.toHaveAttribute("data-scroll-locked");
});

test("tabbing out of the open menu closes it", async () => {
  // Focus on the page under the backdrop would scroll a page the user cannot act on.
  renderSpeedDial();
  const outside = document.createElement("button");
  document.body.append(outside);
  try {
    await user.click(trigger());
    screen.getByRole("button", { name: "搜尋" }).focus();

    await user.tab();

    expect(outside).toHaveFocus();
    expect(currentHash).toBe("");
  } finally {
    outside.remove();
  }
});

test("tabbing between the trigger and the options keeps the menu open", async () => {
  renderSpeedDial();
  await user.click(trigger());
  trigger().focus();

  await user.tab();

  expect(screen.getByRole("button", { name: "新增交易紀錄" })).toHaveFocus();
  expect(currentHash).toBe("#@");
});

test("an option opens its page once its bounce ends, and a second option does nothing", async () => {
  renderSpeedDial();
  await user.click(trigger());
  const option = screen.getByRole("button", { name: "新增買賣計畫" });

  await user.click(option);
  await user.click(screen.getByRole("button", { name: "新增現金股利" }));
  expect(currentPath).toBe("/records");

  act(() => endAnimation(option));

  expect(currentPath).toBe("/plans/new");
});

test("a second tap on 「搜尋」 during its bounce leaves the keyboard to the search page", async () => {
  // The keyboard stays open only while a field has focus.
  renderSpeedDial();
  await user.click(trigger());
  const option = screen.getByRole("button", { name: "搜尋" });

  await user.click(option);
  const keyboardOpener = document.activeElement;
  expect(keyboardOpener).toBeInstanceOf(HTMLInputElement);
  await user.click(option);
  expect(keyboardOpener).toHaveFocus();

  act(() => endAnimation(option));
  expect(currentPath).toBe("/search");
});

test("an option held until its bounce ends opens its page on release", async () => {
  // The user has seen the bounce by then, so a second one would only delay the page.
  renderSpeedDial();
  await user.click(trigger());
  const option = screen.getByRole("button", { name: "新增買賣計畫" });

  await user.pointer({ keys: "[MouseLeft>]", target: option });
  act(() => endAnimation(option));
  expect(currentPath).toBe("/records");

  await user.pointer({ keys: "[/MouseLeft]", target: option });
  expect(currentPath).toBe("/plans/new");
});

test("an option chosen with the keyboard opens its page once its bounce ends", async () => {
  renderSpeedDial();
  await user.click(trigger());
  const option = screen.getByRole("button", { name: "新增買賣計畫" });
  option.focus();

  await user.keyboard("{Enter}");
  expect(currentPath).toBe("/records");

  act(() => endAnimation(option));
  expect(currentPath).toBe("/plans/new");
});

test("a press on an option that does not become a click keeps the page", async () => {
  // A drag that starts on an option scrolls the list of a short viewport.
  renderSpeedDial();
  await user.click(trigger());
  const option = screen.getByRole("button", { name: "新增買賣計畫" });

  fireEvent.pointerDown(option);
  act(() => endAnimation(option));
  expect(currentPath).toBe("/records");

  await user.click(option);
  act(() => endAnimation(option));
  expect(currentPath).toBe("/plans/new");
});

test("[REC-R10.5] closing the menu during an option's bounce keeps the page", async () => {
  renderSpeedDial();
  await user.click(trigger());
  const option = screen.getByRole("button", { name: "新增買賣計畫" });
  await user.click(option);

  act(() => navigate(-1));
  act(() => endAnimation(option));

  expect(currentPath).toBe("/records");
  expect(currentHash).toBe("");

  // The option works again the next time the menu opens.
  await user.click(trigger());
  await user.click(option);
  act(() => endAnimation(option));
  expect(currentPath).toBe("/plans/new");
});

// The screen follows the browser's history only after the browser has moved, so a second
// request can come while the menu still shows its old state.
async function renderRecordsAfterMarket(): Promise<void> {
  const router = renderInBrowserRouter(
    [
      { path: "/market", element: null },
      {
        path: "/records",
        element: (
          <main tabIndex={-1}>
            <SpeedDial />
          </main>
        ),
      },
    ],
    { initialPath: "/market" },
  );
  await act(() => router.navigate("/records"));
}

const waitForHistory = (): Promise<void> =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));

const backdrop = (): HTMLElement =>
  document.querySelector('[class*="background"]') as HTMLElement;

async function expectMenuToCloseInOneMove(
  close: () => void | Promise<void>,
): Promise<void> {
  await renderRecordsAfterMarket();
  await user.click(trigger());
  trigger().focus();
  expect(getCurrentLocation().hash).toBe("#@");
  const go = vi.spyOn(window.history, "go");

  await close();
  await waitForHistory();

  // A browser makes every move it is asked for, while jsdom makes one move of two that
  // are asked for together, so the page alone would not show the second.
  expect(go.mock.calls).toEqual([[-1]]);
  expect(getCurrentPath()).toBe("/records");
  expect(getCurrentLocation().hash).toBe("");
}

test("[REC-R10.6] a tap on the backdrop closes the menu and keeps the page", () =>
  // The tap's press would take focus to the page before its click.
  expectMenuToCloseInOneMove(() => userEvent.click(backdrop(), { delay: null })));

test.each([
  ["a double click on the backdrop", () => fireEvent.click(backdrop())],
  ["a double click on the trigger", () => fireEvent.click(trigger())],
  ["pressing Escape twice", () => fireEvent.keyDown(window, { key: "Escape" })],
])("%s closes the menu and keeps the page", (_, requestClose) =>
  expectMenuToCloseInOneMove(() => {
    requestClose();
    requestClose();
  }),
);

test("a double click on the trigger opens the menu once", async () => {
  await renderRecordsAfterMarket();

  act(() => {
    trigger().click();
    trigger().click();
  });
  await waitForHistory();
  expect(getCurrentLocation().hash).toBe("#@");

  await pressBack();
  expect(getCurrentPath()).toBe("/records");
  expect(getCurrentLocation().hash).toBe("");
});
