import { useSyncExternalStore } from "react";

import Util from "./util";

// ACCT-R18: the browser may report a network before the network works.
const RESTORE_SETTLE_DELAY_MS = 2000;

// ACCT-R18's 「瀏覽器的回報」: the events plus `navigator.onLine` read when the page
// opens, returns to view or comes back from the bfcache, because a browser may send no
// event while the page is hidden or frozen.
let isBrowserOnline = typeof navigator === "undefined" ? true : navigator.onLine;
let offlineSince = isBrowserOnline ? null : Date.now();
const listeners = new Set<() => void>();
const restoreListeners = new Set<() => void>();
let restoreTimer: number | undefined;

export function updateNetworkStatus(): void {
  if (navigator.onLine === isBrowserOnline) return;
  isBrowserOnline = navigator.onLine;
  offlineSince = isBrowserOnline ? null : Date.now();
  for (const listener of listeners) listener();

  window.clearTimeout(restoreTimer);
  if (isBrowserOnline) {
    restoreTimer = window.setTimeout(() => {
      for (const listener of restoreListeners) listener();
    }, RESTORE_SETTLE_DELAY_MS);
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("online", updateNetworkStatus);
  window.addEventListener("offline", updateNetworkStatus);
  Util.addPageReturnListener(updateNetworkStatus);
}

export function isOnline(): boolean {
  return isBrowserOnline;
}

/** When the browser started reporting no network, or null while it reports one. */
export function getOfflineSince(): number | null {
  return offlineSince;
}

export function addNetworkStatusListener(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Calls `listener` once a restored network has had time to work. The wait belongs to
 * the network, not to the listener, so a page that opens during it is called too.
 */
export function addNetworkRestoreListener(listener: () => void): () => void {
  restoreListeners.add(listener);
  return () => restoreListeners.delete(listener);
}

export function useIsOnline(): boolean {
  return useSyncExternalStore(addNetworkStatusListener, isOnline, () => true);
}
