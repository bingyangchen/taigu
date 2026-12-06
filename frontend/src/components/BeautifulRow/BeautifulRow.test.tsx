import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";

import { endRipples } from "../../testing/animation";
import { DESKTOP, mockViewport } from "../../testing/viewport";
import BeautifulRow from "./BeautifulRow";

const user = userEvent.setup();

beforeEach(() => {
  mockViewport(DESKTOP);
});

/**
 * A row such as 資料控制's export starts a download each time it acts, so holding a key
 * on it must not start one per key repeat.
 */
test("acts once when Enter is held down", async () => {
  const onClick = vi.fn();
  render(<BeautifulRow onClick={onClick}>匯出交易紀錄</BeautifulRow>);
  screen.getByRole("button", { name: "匯出交易紀錄" }).focus();

  // Each ripple ends before the next key repeat, as when the key stays down longer
  // than the animation.
  const holdingUser = userEvent.setup({ delay: 0, advanceTimers: endRipples });
  await holdingUser.keyboard("{Enter>8/}");
  endRipples();

  expect(onClick).toHaveBeenCalledTimes(1);
});

test("ignores clicks while waiting", async () => {
  const onClick = vi.fn();
  render(
    <BeautifulRow onClick={onClick} waiting>
      更換綁定的帳號
    </BeautifulRow>,
  );

  await user.click(screen.getByRole("button", { name: "更換綁定的帳號" }));
  endRipples();

  expect(onClick).not.toHaveBeenCalled();
});

test("acts at once with reduced motion", async () => {
  mockViewport({ ...DESKTOP, prefersReducedMotion: true });
  const onClick = vi.fn();
  render(<BeautifulRow onClick={onClick}>匯出交易紀錄</BeautifulRow>);

  await user.click(screen.getByRole("button", { name: "匯出交易紀錄" }));

  expect(onClick).toHaveBeenCalledTimes(1);
});

test("drops the click whose ripple is cancelled and takes the next one", async () => {
  const onClick = vi.fn();
  render(<BeautifulRow onClick={onClick}>匯出交易紀錄</BeautifulRow>);
  const row = screen.getByRole("button", { name: "匯出交易紀錄" });

  await user.click(row);
  const ripple = document.querySelector("[data-ripple]");
  expect(ripple).toBeInTheDocument();
  fireEvent(ripple as Element, new Event("animationcancel"));
  expect(onClick).not.toHaveBeenCalled();

  await user.click(row);
  endRipples();
  expect(onClick).toHaveBeenCalledTimes(1);
});
