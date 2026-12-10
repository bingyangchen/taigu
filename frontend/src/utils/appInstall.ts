import { useSyncExternalStore } from "react";

import { useIsPWA } from "./mediaQuery";

// INSTALL-R1's three ways to install Taigu, and the values INSTALL-R2 keeps in this
// browser. The welcome page imports this module, and src/prerender.tsx renders that
// page in Node, so nothing here reads browser globals while the module loads.

type IosDevice = "iphone" | "ipad";
// Chrome's steps exist only for the iPhone (INSTALL-R1).
export type StepGuide =
  | { device: IosDevice; browser: "safari" }
  | { device: "iphone"; browser: "chrome" };

export type InstallMethod =
  | { kind: "direct" }
  | { kind: "steps"; guide: StepGuide }
  | { kind: "none" };

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<unknown>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const NO_INSTALL: InstallMethod = { kind: "none" };
const DIRECT_INSTALL: InstallMethod = { kind: "direct" };

// Set in localStorage once the user picks 「不再顯示」 (INSTALL-R2). ACCT-R17 does
// not clear it, because it belongs to the browser, not the account.
const PROMPT_OFF_STORAGE_KEY = "install-prompt-off";
// Set in sessionStorage once the user closes the prompt, so it holds for this tab
// across reloads, and a new tab starts without it (INSTALL-R2). Safari on the iOS 26.2
// simulator kept it when it reloaded a tab whose WebContent process had
// ended, as Safari ends it to drop a background tab from memory, but cleared it when
// Safari itself restarted and restored the tab.
const PROMPT_CLOSED_STORAGE_KEY = "install-prompt-closed";

// Tokens of the iOS browsers and in-app browsers that send a Safari-like User-Agent
// but cannot follow the Safari or Chrome steps. Brave, SFSafariViewController in other
// apps, and other browsers that send Safari's User-Agent unchanged cannot be told
// apart from Safari, so they get Safari's steps (INSTALL-R1).
// Instagram and KakaoTalk may put a space before the version instead of a slash.
const OTHER_IOS_BROWSER_PATTERN =
  /\b(?:FxiOS|EdgiOS|OPiOS|OPT|GSA|Line|DuckDuckGo|YaBrowser|MicroMessenger|FBAV|FBIOS|FBAN)\/|\b(?:Instagram|KAKAOTALK)[ /]/u;

// Chrome sends `beforeinstallprompt` again right after the user cancels its install
// dialog. Waiting this long for it keeps the install buttons from flickering away.
const NEXT_INSTALL_PROMPT_WAIT_MS = 1000;

let deferredPrompt: BeforeInstallPromptEvent | null = null;
// The event whose install dialog is on screen.
let promptingEvent: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The one place that receives `beforeinstallprompt`; call it once at startup. */
export function listenForInstallPrompt(): void {
  window.addEventListener("beforeinstallprompt", (event) => {
    // Keeps Chrome's own mini-infobar from showing beside Taigu's prompt.
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    notify();
  });
  // Also covers an install from Chrome's own address bar while Taigu's prompt shows.
  // Whether the saved event's `prompt()` then throws or does nothing is untested;
  // dropping the event here avoids both.
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    notify();
  });
  // 「不再顯示」 picked in another tab (INSTALL-R2).
  window.addEventListener("storage", (event) => {
    if (event.key === PROMPT_OFF_STORAGE_KEY || event.key === null) notify();
  });
}

// The shortest side of the smallest iPad screen (iPad mini, 744pt) is far above the
// longest iPhone's (440pt).
const MIN_IPAD_SCREEN_SIDE = 600;

/** Which step guide fits this browser, or null where INSTALL-R1 offers no steps. */
function parseStepGuide(
  userAgent: string,
  maxTouchPoints: number,
  screenShortSide: number,
): StepGuide | null {
  let device: IosDevice;
  if (/\b(?:iPhone|iPod)\b/u.test(userAgent)) {
    device = "iphone";
  } else if (/\biPad\b/u.test(userAgent)) {
    device = "ipad";
  } else if (/\bMacintosh\b/u.test(userAgent) && maxTouchPoints > 1) {
    // iPadOS Safari sends the Mac User-Agent by default, and so does iPhone Safari on
    // a desktop site; a Mac has no touch screen. On the iOS 26.2 simulator,
    // iPhone 17 Safari on a desktop site sent the Mac User-Agent with
    // `maxTouchPoints` 5 and its screen still 402 × 874.
    device = screenShortSide >= MIN_IPAD_SCREEN_SIDE ? "ipad" : "iphone";
  } else {
    return null;
  }
  if (OTHER_IOS_BROWSER_PATTERN.test(userAgent)) return null;
  if (/\bCriOS\//u.test(userAgent)) {
    // No steps for Chrome on an iPad (INSTALL-R1's rationale). Chrome on a desktop
    // site sends `CriOS/` too and gets the iPhone steps.
    return device === "iphone" ? { device, browser: "chrome" } : null;
  }

  // WKWebView in other apps leaves out `Version/` and `Safari/`.
  if (/\bVersion\/[\d.]+.*\bSafari\//u.test(userAgent)) {
    return { device, browser: "safari" };
  }
  return null;
}

let thisBrowserStepGuide: StepGuide | null | undefined;

function getThisBrowserStepGuide(): StepGuide | null {
  thisBrowserStepGuide ??= parseStepGuide(
    navigator.userAgent,
    navigator.maxTouchPoints,
    Math.min(window.screen.width, window.screen.height),
  );
  return thisBrowserStepGuide;
}

/** INSTALL-R1's way to install Taigu in this browser right now. */
export function useInstallMethod(): InstallMethod {
  const isPWA = useIsPWA();
  const canPromptDirectly = useSyncExternalStore(
    subscribe,
    () => deferredPrompt !== null,
    () => false,
  );
  const stepGuide = useSyncExternalStore(
    subscribe,
    getThisBrowserStepGuide,
    () => null,
  );
  if (isPWA) return NO_INSTALL;
  if (stepGuide) return { kind: "steps", guide: stepGuide };
  return canPromptDirectly ? DIRECT_INSTALL : NO_INSTALL;
}

/**
 * Shows the browser's own install dialog. The install buttons stay while it is on
 * screen. The saved event can prompt only once, so after the user's choice direct
 * install stops, unless the browser sends `beforeinstallprompt` again, as Chrome does
 * once the user cancels the dialog.
 *
 * This does not use `navigator.install()`: on macOS Chrome 158, Chrome
 * sent no new `beforeinstallprompt` after the user cancelled the dialog that
 * `navigator.install()` opened, so the install buttons never came back. Its presence
 * does not tell whether Taigu can be installed either: with Taigu already installed,
 * Chrome sends no `beforeinstallprompt`, and `navigator.install()` opens a dialog to
 * pick the app to open with, whose promise never settles.
 */
export async function promptDirectInstall(): Promise<void> {
  const event = deferredPrompt;
  if (!event || promptingEvent) return;
  promptingEvent = event;
  try {
    await event.prompt();
    const { outcome } = await event.userChoice;
    if (outcome === "dismissed") await waitForNextInstallPrompt(event);
  } catch (error) {
    // The browser no longer takes this event, so direct install stops below until it
    // sends a new one.
    if (!(error instanceof DOMException)) throw error;
  } finally {
    promptingEvent = null;
    if (deferredPrompt === event) {
      deferredPrompt = null;
      notify();
    }
  }
}

function waitForNextInstallPrompt(usedEvent: BeforeInstallPromptEvent): Promise<void> {
  return new Promise((resolve) => {
    const finish = (): void => {
      window.clearTimeout(timer);
      unsubscribe();
      resolve();
    };
    const timer = window.setTimeout(finish, NEXT_INSTALL_PROMPT_WAIT_MS);
    const unsubscribe = subscribe(() => {
      if (deferredPrompt !== usedEvent) finish();
    });
  });
}

/**
 * Whether INSTALL-R2's storage lets the prompt show: the browser can reach its
 * storage, the user never picked 「不再顯示」 in this browser, and did not close the
 * prompt in this tab.
 */
function canStorageShowInstallPrompt(): boolean {
  try {
    return (
      window.localStorage.getItem(PROMPT_OFF_STORAGE_KEY) !== "1" &&
      window.sessionStorage.getItem(PROMPT_CLOSED_STORAGE_KEY) !== "1"
    );
  } catch {
    return false;
  }
}

/** INSTALL-R2's storage conditions, which change when the user dismisses the prompt. */
export function useCanStorageShowInstallPrompt(): boolean {
  return useSyncExternalStore(subscribe, canStorageShowInstallPrompt, () => false);
}

/** Records 「不再顯示」 (INSTALL-R2). */
export function turnOffInstallPrompt(): void {
  setStorageFlag(() => window.localStorage, PROMPT_OFF_STORAGE_KEY);
}

/** Records that the user closed the prompt in this tab (INSTALL-R2). */
export function closeInstallPromptInThisTab(): void {
  setStorageFlag(() => window.sessionStorage, PROMPT_CLOSED_STORAGE_KEY);
}

function setStorageFlag(getStorage: () => Storage, key: string): void {
  try {
    getStorage().setItem(key, "1");
  } catch {
    // Without storage the prompt does not show anyway.
  }
  notify();
}

/** Lets tests start from a fresh page load. */
export function resetInstallStateForTesting(): void {
  deferredPrompt = null;
  promptingEvent = null;
  thisBrowserStepGuide = undefined;
  notify();
}
