import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  MemoryRouter,
  type NavigateFunction,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { beforeEach, expect, test } from "vitest";

import { endAnimation } from "../../testing/animation";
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
