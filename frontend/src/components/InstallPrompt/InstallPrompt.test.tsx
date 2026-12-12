import { act, cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import { type DataRouter, Outlet, useLocation } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";

import { endAnimation } from "../../testing/animation";
import {
  ANDROID_CHROME,
  DESKTOP_FIREFOX,
  IPHONE_SAFARI,
  openInBrowser,
  openNewTab,
  reloadPage,
  sendInstallPromptEvent,
} from "../../testing/appInstall";
import { renderInBrowserRouter } from "../../testing/router";
import { mockViewport, PHONE_PORTRAIT } from "../../testing/viewport";
import { listenForInstallPrompt } from "../../utils/appInstall";
import SpeedDial from "../SpeedDial/SpeedDial";
import InstallPrompt from "./InstallPrompt";

const user = userEvent.setup({ delay: null });

beforeAll(() => {
  listenForInstallPrompt();
  // index.html's root for modals and bottom sheets.
  const modalRoot = document.createElement("div");
  modalRoot.id = "modal-root";
  document.body.append(modalRoot);
});

// With reduced motion the prompt leaves at once, since jsdom runs no animation.
const PHONE = { ...PHONE_PORTRAIT, prefersReducedMotion: true };

beforeEach(() => {
  mockViewport(PHONE);
});

afterEach(() => {
  for (const dialog of document.querySelectorAll("[data-test-dialog]")) dialog.remove();
});

/**
 * Main's layout as far as INSTALL-R2 sees it: NAV-R2's pages, a full-screen page
 * (the search page) inside the same layout, and the settings page outside it.
 */
function AppLayout() {
  const { pathname } = useLocation();
  return (
    <>
      <Outlet />
      <InstallPrompt isOnNavigationPage={pathname !== "/search"} />
    </>
  );
}

function renderPages(
  initialPath = "/",
  dashboard: React.ReactNode = <p>儀表板</p>,
): DataRouter {
  return renderInBrowserRouter(
    [
      {
        path: "/",
        element: <AppLayout />,
        children: [
          { path: "", element: dashboard },
          { path: "market", element: <p>市場</p> },
          { path: "search", element: <p>搜尋</p> },
        ],
      },
      { path: "/settings", element: <p>設定</p> },
    ],
    { initialPath },
  );
}

function queryPrompt(): HTMLElement | null {
  return screen.queryByRole("region", { name: "安裝 Taigu" });
}

/** A bottom sheet or a modal, which Radix renders with role="dialog". */
async function openDialog(): Promise<HTMLElement> {
  const dialog = document.createElement("div");
  dialog.setAttribute("role", "dialog");
  dialog.dataset.testDialog = "";
  await act(async () => {
    document.getElementById("modal-root")?.append(dialog);
  });
  return dialog;
}

async function closeDialog(dialog: HTMLElement): Promise<void> {
  await act(async () => {
    dialog.remove();
  });
}

async function navigate(router: DataRouter, path: string): Promise<void> {
  await act(async () => {
    await router.navigate(path);
  });
}

test("[INSTALL-R2.1] shows the prompt the first time Taigu opens", () => {
  openInBrowser(ANDROID_CHROME);
  sendInstallPromptEvent();
  renderPages("/");

  expect(queryPrompt()).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "安裝" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "不再顯示" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "關閉" })).toBeInTheDocument();
});

test("[INSTALL-R2.2] shows the prompt in Safari on the iPhone", () => {
  openInBrowser(IPHONE_SAFARI);
  renderPages("/");

  expect(queryPrompt()).toBeInTheDocument();
});

test("[INSTALL-R2.3] keeps the prompt while moving between pages", async () => {
  openInBrowser(ANDROID_CHROME);
  sendInstallPromptEvent();
  const router = renderPages("/");
  const prompt = queryPrompt();
  expect(prompt).toBeInTheDocument();

  await navigate(router, "/market");
  expect(screen.getByText("市場")).toBeInTheDocument();
  expect(queryPrompt()).toBe(prompt);

  await navigate(router, "/");
  expect(queryPrompt()).toBe(prompt);
});

test("[INSTALL-R2.4] shows the prompt again in a new tab after closing it", async () => {
  openInBrowser(ANDROID_CHROME);
  sendInstallPromptEvent();
  renderPages("/");
  await user.click(screen.getByRole("button", { name: "關閉" }));

  cleanup();
  reloadPage();
  sendInstallPromptEvent();
  renderPages("/");
  expect(queryPrompt()).not.toBeInTheDocument();

  cleanup();
  openNewTab();
  sendInstallPromptEvent();
  renderPages("/");
  expect(queryPrompt()).toBeInTheDocument();
});

test("[INSTALL-R2.5] does not show the prompt after 「不再顯示」", async () => {
  openInBrowser(ANDROID_CHROME);
  sendInstallPromptEvent();
  renderPages("/");
  await user.click(screen.getByRole("button", { name: "不再顯示" }));

  // A reload, and the next day's visit in a new tab.
  for (const reopen of [reloadPage, openNewTab]) {
    cleanup();
    reopen();
    sendInstallPromptEvent();
    renderPages("/");
    expect(queryPrompt()).not.toBeInTheDocument();
  }
});

test("[INSTALL-R2.6] keeps the prompt after a cancel in Chrome's install dialog", async () => {
  openInBrowser(ANDROID_CHROME);
  const prompt = sendInstallPromptEvent("dismissed");
  renderPages("/");

  await user.click(screen.getByRole("button", { name: "安裝" }));
  expect(prompt).toHaveBeenCalledOnce();
  // Chrome sends beforeinstallprompt again once the user cancels its dialog.
  const nextPrompt = sendInstallPromptEvent();
  // Past the wait for that event, after which the used event alone would hide it.
  await act(() => new Promise((resolve) => setTimeout(resolve, 1100)));
  expect(queryPrompt()).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "安裝" }));
  expect(nextPrompt).toHaveBeenCalledOnce();

  cleanup();
  reloadPage();
  sendInstallPromptEvent();
  renderPages("/");
  expect(queryPrompt()).toBeInTheDocument();
});

test("[INSTALL-R2.7] does not show the prompt in the PWA", () => {
  mockViewport({ ...PHONE, isPWA: true });
  openInBrowser(IPHONE_SAFARI);
  renderPages("/");

  expect(queryPrompt()).not.toBeInTheDocument();
});

test("[INSTALL-R2.8] does not show the prompt where Taigu offers no install", () => {
  openInBrowser(DESKTOP_FIREFOX);
  renderPages("/");

  expect(queryPrompt()).not.toBeInTheDocument();
});

test("[INSTALL-R2.9] does not show the prompt without storage", () => {
  openInBrowser(ANDROID_CHROME);
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new DOMException("The operation is insecure.", "SecurityError");
  });
  sendInstallPromptEvent();
  renderPages("/");

  expect(queryPrompt()).not.toBeInTheDocument();
});

test("[INSTALL-R2.10] shows the prompt only on NAV-R2's pages", async () => {
  openInBrowser(ANDROID_CHROME);
  sendInstallPromptEvent();
  const router = renderPages("/settings");
  expect(screen.getByText("設定")).toBeInTheDocument();
  expect(queryPrompt()).not.toBeInTheDocument();

  await navigate(router, "/");
  expect(queryPrompt()).toBeInTheDocument();

  await navigate(router, "/settings");
  expect(queryPrompt()).not.toBeInTheDocument();

  await navigate(router, "/");
  expect(queryPrompt()).toBeInTheDocument();
});

test("[INSTALL-R2.11] shows the prompt once Taigu becomes installable", () => {
  vi.useFakeTimers();
  openInBrowser(ANDROID_CHROME);
  renderPages("/");
  expect(queryPrompt()).not.toBeInTheDocument();

  act(() => {
    vi.advanceTimersByTime(3000);
  });
  sendInstallPromptEvent();

  expect(queryPrompt()).toBeInTheDocument();
});

test("[INSTALL-R2.12] waits for the bottom sheet to close", async () => {
  openInBrowser(ANDROID_CHROME);
  renderPages("/");
  const sheet = await openDialog();
  sendInstallPromptEvent();
  expect(queryPrompt()).not.toBeInTheDocument();

  await closeDialog(sheet);

  expect(queryPrompt()).toBeInTheDocument();
});

test("[INSTALL-R2.15] waits for the add menu to close", async () => {
  openInBrowser(ANDROID_CHROME);
  sendInstallPromptEvent();
  renderPages("/", <SpeedDial />);
  expect(queryPrompt()).toBeInTheDocument();

  const trigger = screen.getByRole("button", { name: "新增或搜尋" });
  await user.click(trigger);
  expect(queryPrompt()).not.toBeInTheDocument();

  await user.click(trigger);
  await waitFor(() => expect(queryPrompt()).toBeInTheDocument());
});

test("[INSTALL-R2.13] does not show the prompt once Taigu is installed", async () => {
  openInBrowser(ANDROID_CHROME);
  sendInstallPromptEvent("accepted");
  renderPages("/");

  await user.click(screen.getByRole("button", { name: "安裝" }));
  act(() => {
    window.dispatchEvent(new Event("appinstalled"));
  });

  expect(queryPrompt()).not.toBeInTheDocument();
});

test("[INSTALL-R2.14] does not show the prompt when Safari reloads the tab", async () => {
  openInBrowser(IPHONE_SAFARI);
  renderPages("/");
  await user.click(screen.getByRole("button", { name: "關閉" }));

  cleanup();
  reloadPage();
  renderPages("/");

  expect(queryPrompt()).not.toBeInTheDocument();
});

test("[INSTALL-R3.1] keeps the prompt until the user acts", () => {
  vi.useFakeTimers();
  openInBrowser(ANDROID_CHROME);
  sendInstallPromptEvent();
  renderPages("/");

  act(() => {
    vi.advanceTimersByTime(60_000);
  });

  expect(queryPrompt()).toBeInTheDocument();
});

test("[INSTALL-R3.2] closes the prompt and stays on the page", async () => {
  openInBrowser(ANDROID_CHROME);
  sendInstallPromptEvent();
  renderPages("/");

  await user.click(screen.getByRole("button", { name: "關閉" }));

  expect(queryPrompt()).not.toBeInTheDocument();
  expect(screen.getByText("儀表板")).toBeInTheDocument();
});

test("[INSTALL-R3.3] 「不再顯示」 closes the prompt and stays on the page", async () => {
  openInBrowser(ANDROID_CHROME);
  sendInstallPromptEvent();
  renderPages("/");

  await user.click(screen.getByRole("button", { name: "不再顯示" }));

  expect(queryPrompt()).not.toBeInTheDocument();
  expect(screen.getByText("儀表板")).toBeInTheDocument();
});

test("[INSTALL-R3.4] hides the prompt while a bottom sheet is open", async () => {
  openInBrowser(IPHONE_SAFARI);
  renderPages("/");
  expect(queryPrompt()).toBeInTheDocument();

  const sheet = await openDialog();
  expect(queryPrompt()).not.toBeInTheDocument();

  await closeDialog(sheet);
  expect(queryPrompt()).toBeInTheDocument();
});

test("[INSTALL-R3.5] shows the prompt again after the step guide closes", async () => {
  openInBrowser(IPHONE_SAFARI);
  renderPages("/");

  await user.click(screen.getByRole("button", { name: "安裝" }));
  expect(await screen.findByRole("dialog", { name: "加入主畫面" })).toBeInTheDocument();
  expect(queryPrompt()).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "知道了" }));
  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "加入主畫面" }),
    ).not.toBeInTheDocument(),
  );
  // The prompt sees the modal root change through a MutationObserver, one task later.
  await waitFor(() => expect(queryPrompt()).toBeInTheDocument());
});

test("keeps the prompt off the full-screen pages until the user comes back", async () => {
  openInBrowser(ANDROID_CHROME);
  sendInstallPromptEvent();
  const router = renderPages("/search");
  expect(queryPrompt()).not.toBeInTheDocument();

  await navigate(router, "/");

  expect(queryPrompt()).toBeInTheDocument();
});

test("closes the prompt with Escape while focus is in it", async () => {
  openInBrowser(ANDROID_CHROME);
  sendInstallPromptEvent();
  renderPages("/");

  act(() => {
    screen.getByRole("button", { name: "不再顯示" }).focus();
  });
  await user.keyboard("{Escape}");

  expect(queryPrompt()).not.toBeInTheDocument();
});

test("slides the prompt out before removing it", async () => {
  mockViewport(PHONE_PORTRAIT);
  openInBrowser(ANDROID_CHROME);
  sendInstallPromptEvent();
  renderPages("/");

  await user.click(screen.getByRole("button", { name: "關閉" }));
  const prompt = queryPrompt();
  expect(prompt).toBeInTheDocument();

  endAnimation(prompt as HTMLElement);
  expect(queryPrompt()).not.toBeInTheDocument();
});

test("returns focus to 「安裝」 once the step guide closes", async () => {
  openInBrowser(IPHONE_SAFARI);
  renderPages("/");

  await user.click(screen.getByRole("button", { name: "安裝" }));
  await user.click(await screen.findByRole("button", { name: "知道了" }));

  await waitFor(() =>
    expect(screen.getByRole("button", { name: "安裝" })).toHaveFocus(),
  );
});

test("hides the prompt once 「不再顯示」 is picked in another tab", () => {
  openInBrowser(ANDROID_CHROME);
  sendInstallPromptEvent();
  renderPages("/");
  expect(queryPrompt()).toBeInTheDocument();

  act(() => {
    window.localStorage.setItem("install-prompt-off", "1");
    window.dispatchEvent(new StorageEvent("storage", { key: "install-prompt-off" }));
  });

  expect(queryPrompt()).not.toBeInTheDocument();
});

test("announces the prompt once, not again after a bottom sheet", async () => {
  openInBrowser(IPHONE_SAFARI);
  renderPages("/");
  const liveRegion = document.body.querySelector("[aria-live]") as HTMLElement;
  expect(liveRegion).toHaveTextContent("安裝 Taigu");

  const sheet = await openDialog();
  expect(liveRegion).toHaveTextContent("安裝 Taigu");
  await closeDialog(sheet);

  expect(liveRegion).toHaveTextContent("安裝 Taigu");
});
