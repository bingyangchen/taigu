// Decides when the page reloads into a newer version of the frontend. The rules are in
// docs/specs/capabilities/app-updates.md; its words for them, such as 「換頁」 and
// 「使用者的操作」, are the ones used here.

import { useLayoutEffect } from "react";
import type { DataRouter, Location, RouterState } from "react-router-dom";

import type { AppStore } from "../redux/store";
import { SERVICE_WORKER_URL } from "../serviceWorkerRegistration";
import { isOnline } from "./network";
import Util from "./util";

const UPDATE_CHECK_INTERVAL_MS = 60_000;
const FRONTEND_CHECK_TIMEOUT_MS = 5000;

// Set in sessionStorage by a reload after a rejection, until the backend accepts a
// request, so a deployed version that is also too old does not reload forever.
const RELOADED_AFTER_REJECTION_KEY = "reloadedAfterRejection";

type ReloadProgress =
  | "none"
  // No request goes out any more.
  | "decided"
  // The browser reloads once the router has the URL to open in the address bar.
  | "ready";

interface State {
  app: { router: DataRouter; store: AppStore } | null;

  /** The browser has downloaded a newer version. */
  hasNewVersion: boolean;

  /** The backend rejected the last request it answered. */
  isRejected: boolean;

  /** The backend rejected the user's action since the last page change or retry. */
  hasRejectedAction: boolean;
  holdCount: number;
  fillingCount: number;
  reloadProgress: ReloadProgress;
  reloadedLocation: Location | null;
  reloadListeners: Set<() => void>;
  pageChangeDecision: Promise<unknown> | null;
  frontendCheck: Promise<boolean> | null;
}

const makeInitialState = (): State => ({
  app: null,
  hasNewVersion: false,
  isRejected: false,
  hasRejectedAction: false,
  holdCount: 0,
  fillingCount: 0,
  reloadProgress: "none",
  reloadedLocation: null,
  reloadListeners: new Set(),
  pageChangeDecision: null,
  frontendCheck: null,
});

let state = makeInitialState();

/**
 * Call it before the router renders, so that a page change is decided on before the
 * new page sends a request. Returns a function that stops it, for tests.
 */
export function startAppUpdate(router: DataRouter, store: AppStore): () => void {
  state.app = { router, store };
  const stops = [
    watchPageChanges(router),
    watchNewVersion(),
    scheduleUpdateChecks(),
    reloadAgainOnHistoryMoves(),
  ];
  return () => {
    for (const stop of stops) stop();
    state = makeInitialState();
  };
}

function watchPageChanges(router: DataRouter): () => void {
  let shownPathname = router.state.location.pathname;
  return router.subscribe(({ location, navigation }: RouterState) => {
    // A page that needs login is still to be drawn while its loader runs, but the user
    // has already left the last one.
    const { pathname } = navigation.location ?? location;
    if (pathname !== shownPathname) {
      shownPathname = pathname;
      handlePageChange();
    }
    if (location !== state.reloadedLocation) reloadIfReady();
  });
}

// A page that the browser restores from the bfcache, or that iOS had suspended, still gets
// the `controllerchange` it missed (Chrome 159, and Safari and an installed PWA on iOS
// 26.2), so returning to a page needs no check of its own for a new controller.
function watchNewVersion(): () => void {
  const { serviceWorker } = navigator;
  if (!serviceWorker) return () => {};
  let previousWorker = serviceWorker.controller;
  const handleControllerChange = (): void => {
    // The first worker of a browser takes over this page too, but updates nothing.
    if (previousWorker) {
      state.hasNewVersion = true;
      if (!isPageDrawn()) swapToNewVersionIfAllowed();
    }
    previousWorker = serviceWorker.controller;
  };
  serviceWorker.addEventListener("controllerchange", handleControllerChange);
  return () =>
    serviceWorker.removeEventListener("controllerchange", handleControllerChange);
}

function scheduleUpdateChecks(): () => void {
  const checkForUpdate = (): void => {
    navigator.serviceWorker
      ?.getRegistration()
      .then((registration) => registration?.update())
      .catch((error: unknown) => {
        // Expected without a network. The next check tries again.
        console.warn("Could not check for a new version:", error);
      });
  };
  const timer = window.setInterval(checkForUpdate, UPDATE_CHECK_INTERVAL_MS);
  const stopListening = Util.addPageReturnListener(checkForUpdate);
  return () => {
    window.clearInterval(timer);
    stopListening();
  };
}

/**
 * Going back after `location.reload()` makes the browser give up the reload, such as
 * when a modal that closes pops its history entry (Chrome 159).
 */
function reloadAgainOnHistoryMoves(): () => void {
  window.addEventListener("popstate", reloadIfReady);
  return () => window.removeEventListener("popstate", reloadIfReady);
}

function handlePageChange(): void {
  if (isReloading()) return;
  allowReloadAfterRejection();
  swapToNewVersionIfAllowed();
  if (!state.isRejected || isReloading()) return;
  const decision = reloadAfterRejection({ isPageChange: true }).finally(() => {
    if (state.pageChangeDecision === decision) state.pageChangeDecision = null;
  });
  state.pageChangeDecision = decision;
}

function isPageDrawn(): boolean {
  if (!state.app) return true;
  const { initialized, navigation } = state.app.router.state;
  return initialized && navigation.state === "idle";
}

function hasSuccessToast(): boolean {
  const toasts = state.app?.store.getState().toast.toasts ?? [];
  return toasts.some((toast) => toast.type === "success");
}

/** UPDATE-R2. */
function swapToNewVersionIfAllowed(): void {
  if (!state.hasNewVersion || isReloading() || state.holdCount > 0) return;
  if (isPageDrawn() && (hasSuccessToast() || !isOnline())) return;
  void reload();
}

/**
 * UPDATE-R4, for every rejection but that of the user's action. Resolves to whether the
 * page reloads.
 */
async function reloadAfterRejection({
  isPageChange,
}: {
  isPageChange: boolean;
}): Promise<boolean> {
  const isAllowed = (): boolean =>
    state.app !== null &&
    state.holdCount === 0 &&
    !state.hasRejectedAction &&
    (isPageChange ||
      (sessionStorage.getItem(RELOADED_AFTER_REJECTION_KEY) === null &&
        !(isPageDrawn() && state.fillingCount > 0)));

  if (!isAllowed()) return false;
  const isReachable = await checkFrontendReachable();

  // Another request, or a new version, may have decided it meanwhile.
  if (isReloading()) return true;
  if (!isReachable || !isAllowed()) return false;
  sessionStorage.setItem(RELOADED_AFTER_REJECTION_KEY, "1");
  void reload({ fromNetwork: true });
  return true;
}

/** Whether Cloudflare Pages answers. The service worker never answers this file. */
function checkFrontendReachable(): Promise<boolean> {
  state.frontendCheck ??= fetch(SERVICE_WORKER_URL, {
    cache: "no-store",
    signal: AbortSignal.timeout(FRONTEND_CHECK_TIMEOUT_MS),
  })
    .then(
      (response) => response.ok,
      () => false,
    )
    .finally(() => {
      state.frontendCheck = null;
    });
  return state.frontendCheck;
}

/**
 * `fromNetwork` opens the version now deployed, even when the browser has not
 * downloaded it (「安裝與更新」 in docs/specs/architecture/frontend-build.md).
 */
async function reload({ fromNetwork = false } = {}): Promise<void> {
  state.reloadProgress = "decided";
  for (const listener of state.reloadListeners) listener();
  if (fromNetwork) {
    try {
      const registration = await navigator.serviceWorker?.getRegistration();
      await registration?.unregister();
    } catch (error) {
      console.error("Could not unregister the service worker:", error);
    }
  }
  state.reloadProgress = "ready";
  reloadIfReady();
}

// `location.reload()` and not `location.assign()`, which drops `history.state` and with
// it the way back. Full discussion in docs/plans/archive/0030-auto-update-frontend.md.
function reloadIfReady(): void {
  if (state.reloadProgress !== "ready" || !isPageDrawn()) return;
  state.reloadedLocation = state.app?.router.state.location ?? null;
  window.location.reload();
}

export function isReloading(): boolean {
  return state.reloadProgress !== "none";
}

/** Calls `listener` once the page is going to reload. */
export function addReloadListener(listener: () => void): () => void {
  const { reloadListeners } = state;
  reloadListeners.add(listener);
  return () => reloadListeners.delete(listener);
}

/**
 * For every request to the backend, before it goes out and once it is answered. Waits
 * while a page change is being decided on, and never resolves once the page is going to
 * reload: an access token refreshed then could log the user out.
 */
export async function waitForReloadDecision(): Promise<void> {
  while (state.pageChangeDecision) await state.pageChangeDecision;
  if (isReloading()) await new Promise(() => {});
}

/** The page does not reload while `operation` runs. */
export async function holdReloadDuring<T>(operation: () => Promise<T>): Promise<T> {
  const currentState = state;
  currentState.holdCount += 1;
  try {
    return await operation();
  } finally {
    currentState.holdCount -= 1;
    if (!isPageDrawn()) swapToNewVersionIfAllowed();
  }
}

export function recordAcceptedRequest(): void {
  state.isRejected = false;
  sessionStorage.removeItem(RELOADED_AFTER_REJECTION_KEY);
}

/**
 * Handles a request that the backend rejected because the frontend is too old. Resolves
 * to whether the page reloads; otherwise the request has failed.
 */
export async function handleRejectedRequest({
  isUserAction,
}: {
  isUserAction: boolean;
}): Promise<boolean> {
  state.isRejected = true;
  if (isUserAction) {
    state.hasRejectedAction = true;
    return false;
  }
  return await reloadAfterRejection({ isPageChange: false });
}

function allowReloadAfterRejection(): void {
  state.hasRejectedAction = false;
  sessionStorage.removeItem(RELOADED_AFTER_REJECTION_KEY);
}

/** Every 「重試」 button runs `retry` through this. */
export function makeRetryHandler(retry: () => void): () => void {
  return () => {
    allowReloadAfterRejection();
    retry();
  };
}

/**
 * For a component that is on screen while the user fills something in (UPDATE-R4), so a
 * rejected request does not reload the page under it.
 */
export function useHoldReloadWhileFilling(): void {
  useLayoutEffect(() => {
    const currentState = state;
    currentState.fillingCount += 1;
    return () => {
      currentState.fillingCount -= 1;
    };
  }, []);
}
