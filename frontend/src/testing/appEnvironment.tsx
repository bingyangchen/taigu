/// <reference types="vitest/jsdom" />
/* global jsdom -- the jsdom instance that Vitest's jsdom environment exposes */
import { Dexie } from "dexie";
import type { ReactNode } from "react";
import { Provider } from "react-redux";
import type { DataRouter, RouteObject } from "react-router-dom";
import { onTestFinished, vi } from "vitest";

import { type AppStore, store } from "../redux/store";
import LocalDatabase from "../storage/localDatabase";
import Api from "../utils/api";
import { startAppUpdate } from "../utils/appUpdate";
import {
  acceptCurrentSession,
  ACCOUNT_DATA_CLEARED,
  SESSION_VERSION_KEY,
} from "../utils/session";
import {
  closePage,
  makeBrowserRouter,
  type PageWrapper,
  showBrowserRouter,
} from "./router";

function withStore(appStore: AppStore): PageWrapper {
  return function StoreProvider({ children }: { children: ReactNode }) {
    return <Provider store={appStore}>{children}</Provider>;
  };
}

/** Adds the elements that `index.html` gives modals and toasts to render into. */
function addPageRoots(): void {
  for (const id of ["modal-root", "toast-root"]) {
    if (document.getElementById(id)) continue;
    const root = document.createElement("div");
    root.id = id;
    document.body.append(root);
    onTestFinished(() => root.remove());
  }
}

/**
 * A connection opened without a schema sees all of a database's tables, including
 * the market caches that `LocalDatabase.clearAll` keeps across accounts.
 */
async function clearIndexedDb(): Promise<void> {
  for (const { name } of await indexedDB.databases()) {
    if (name === undefined) continue;
    const database = new Dexie(name);
    await database.open();
    await Promise.all(database.tables.map((table) => table.clear()));
    database.close();
  }
}

/**
 * Puts the app's state back as a new browser tab of a new profile has it. In
 * `localStorage` it leaves only a session version that the document accepts, as
 * `utils/session.ts` does when it loads.
 *
 * The session version is a new one because the app's modules outlive the test, and
 * some keep state for the session version they saw, such as `pages/Main/viewHistory.ts`
 * with a list's search text; a new version drops that state, as a new document has none.
 */
async function resetAppState(): Promise<void> {
  LocalDatabase.invalidateAccount();
  store.dispatch({ type: ACCOUNT_DATA_CLEARED });
  jsdom.cookieJar.removeAllCookiesSync();
  window.history.replaceState(null, "", "/");
  localStorage.clear();
  localStorage.setItem(SESSION_VERSION_KEY, crypto.randomUUID());
  sessionStorage.clear();
  acceptCurrentSession();
  await clearIndexedDb();
}

/**
 * Puts the app's state back when the current test ends, as `renderInApp` does: the
 * store, cookies, the browser path, `localStorage`, `sessionStorage`, IndexedDB and
 * the module state kept per session version. For a test that uses the app's modules
 * without rendering a page through `renderInApp` or `renderApp`. Call it in the test
 * or in `beforeEach`.
 */
export function resetAppStateWhenTestEnds(): void {
  onTestFinished(resetAppState);
}

let stopAppUpdate: (() => void) | null = null;

/** Watches for new versions as `index.tsx` does, until the page closes. */
function watchAppUpdate(
  start: typeof startAppUpdate,
  router: DataRouter,
  appStore: AppStore,
): void {
  stopAppUpdate?.();
  const stop = start(router, appStore);
  stopAppUpdate = stop;
  onTestFinished(() => {
    if (stopAppUpdate !== stop) return;
    stop();
    stopAppUpdate = null;
  });
}

/**
 * Renders `routes` at `initialPath` as the app renders its pages: on the browser's
 * history (see `renderInBrowserRouter`), beside the modal and toast roots of
 * `index.html`, with the app's store, which `Api` reports its toasts and plan upsell
 * to. Returns the router; `pressBack` and `getCurrentPath` act on it.
 *
 * The store, cookies, `localStorage`, `sessionStorage`, IndexedDB and the module
 * state kept per session version outlive a test, so when the test ends they are put
 * back as a new browser profile has them.
 */
export function renderInApp(
  routes: RouteObject[],
  { initialPath = "/" }: { initialPath?: string } = {},
): DataRouter {
  Api.connectStore(store.dispatch);
  resetAppStateWhenTestEnds();
  addPageRoots();
  const router = makeBrowserRouter(routes, initialPath);
  watchAppUpdate(startAppUpdate, router, store);
  return showBrowserRouter(router, { wrapper: withStore(store) });
}

/**
 * Reloads the tab: unmounts the page, then loads the app anew on the history entry
 * the browser shows, as `index.tsx` does. The app's modules are loaded again, so the
 * page starts from a new store and from what the app kept in `localStorage`,
 * `sessionStorage`, IndexedDB and the history entry's state; its router runs the
 * login check again. Returns the new router, which `pressBack` and `getCurrentPath`
 * act on, and the new store.
 *
 * What the test file imported before the reload, such as `store`, and test helpers
 * that keep state, such as `getChartOption`, still act on the modules from before it:
 * check the reloaded page through the screen and the returned store. Listeners that
 * the earlier modules added to `window` stay, though a real reload drops them.
 */
export async function reloadApp(): Promise<{ router: DataRouter; store: AppStore }> {
  closePage();
  vi.resetModules();
  onTestFinished(resetAppState);
  addPageRoots();
  const { store: newStore } = await import("../redux/store");
  const { default: NewApi } = await import("../utils/api");
  const { startAppUpdate: startNewAppUpdate } = await import("../utils/appUpdate");
  const { createAppRouter } = await import("../appRouter");
  const { loadLoggedInPages } = await import("../utils/loggedInPage");
  await loadLoggedInPages();

  // As in `index.tsx`: the router starts the login check, so `Api` must report to the
  // store before anything awaits.
  const router = createAppRouter();
  NewApi.connectStore(newStore.dispatch);
  watchAppUpdate(startNewAppUpdate, router, newStore);
  showBrowserRouter(router, { wrapper: withStore(newStore) });
  return { router, store: newStore };
}
