// For tests: the browsers INSTALL-R1 tells apart, and the `beforeinstallprompt`
// event a browser sends when it can show its install dialog.

import { act } from "@testing-library/react";
import { vi } from "vitest";

import { resetInstallStateForTesting } from "../utils/appInstall";

export interface TestBrowser {
  userAgent: string;
  maxTouchPoints: number;
  /** The screen's shortest side, in CSS pixels. */
  screenShortSide: number;
}

export const ANDROID_CHROME: TestBrowser = {
  userAgent:
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36",
  maxTouchPoints: 5,
  screenShortSide: 412,
};

export const IPHONE_SAFARI: TestBrowser = {
  userAgent:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1",
  maxTouchPoints: 5,
  screenShortSide: 402,
};

// iPadOS Safari sends the Mac User-Agent by default.
export const IPAD_SAFARI: TestBrowser = {
  userAgent:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Safari/605.1.15",
  maxTouchPoints: 5,
  screenShortSide: 744,
};

export const IPHONE_CHROME: TestBrowser = {
  userAgent:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.7499.92 Mobile/15E148 Safari/604.1",
  maxTouchPoints: 5,
  screenShortSide: 402,
};

export const IPAD_CHROME: TestBrowser = {
  userAgent:
    "Mozilla/5.0 (iPad; CPU OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.7499.92 Mobile/15E148 Safari/604.1",
  maxTouchPoints: 5,
  screenShortSide: 744,
};

// iPhone Safari on a desktop site (「切換為電腦版網站」) sends the Mac User-Agent.
export const IPHONE_SAFARI_DESKTOP_MODE: TestBrowser = {
  userAgent:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Safari/605.1.15",
  maxTouchPoints: 5,
  screenShortSide: 402,
};

// Instagram's in-app browser, with Safari's tokens added so that only the list of
// other browsers can tell it apart; its version follows a space, not a slash.
export const IPHONE_INSTAGRAM: TestBrowser = {
  userAgent:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1 Instagram 326.0.3.30.91",
  maxTouchPoints: 5,
  screenShortSide: 402,
};

export const IPHONE_FIREFOX: TestBrowser = {
  userAgent:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/146.0 Mobile/15E148 Safari/605.1.15",
  maxTouchPoints: 5,
  screenShortSide: 402,
};

export const DESKTOP_FIREFOX: TestBrowser = {
  userAgent:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0",
  maxTouchPoints: 0,
  screenShortSide: 900,
};

/** Makes the page look as if this browser loaded it, with nothing stored yet. */
export function openInBrowser(browser: TestBrowser): void {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(browser.userAgent);
  // jsdom has no maxTouchPoints.
  Object.defineProperty(navigator, "maxTouchPoints", {
    configurable: true,
    value: browser.maxTouchPoints,
  });
  vi.spyOn(window.screen, "width", "get").mockReturnValue(browser.screenShortSide);
  vi.spyOn(window.screen, "height", "get").mockReturnValue(
    Math.round(browser.screenShortSide * 2.2),
  );
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetInstallStateForTesting();
}

/**
 * A reload: what the page kept in memory is gone, while localStorage and this tab's
 * sessionStorage stay.
 */
export function reloadPage(): void {
  resetInstallStateForTesting();
}

/** Taigu opened in a new tab, which starts with an empty sessionStorage. */
export function openNewTab(): void {
  window.sessionStorage.clear();
  resetInstallStateForTesting();
}

/**
 * Sends `beforeinstallprompt`, as Chrome does once it can install Taigu. Returns the
 * event's `prompt`, which shows the browser's install dialog; the user then makes
 * `choice` in it.
 */
export function sendInstallPromptEvent(
  choice: "accepted" | "dismissed" = "dismissed",
): ReturnType<typeof vi.fn> {
  let choose: () => void = () => {};
  const userChoice = new Promise<{ outcome: string }>((resolve) => {
    choose = () => resolve({ outcome: choice });
  });
  const prompt = vi.fn().mockImplementation(() => {
    choose();
    return Promise.resolve({ outcome: choice });
  });
  const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
    prompt,
    userChoice,
  });
  act(() => {
    window.dispatchEvent(event);
  });
  return prompt;
}
