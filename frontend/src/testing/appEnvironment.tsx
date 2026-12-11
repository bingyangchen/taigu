import { Dexie } from "dexie";
import type { ReactNode } from "react";
import { Provider } from "react-redux";
import {
  createBrowserRouter,
  type DataRouter,
  type RouteObject,
} from "react-router-dom";
import { onTestFinished, vi } from "vitest";

import { store } from "../redux/store";
import LocalDatabase from "../storage/localDatabase";
import Api from "../utils/api";
import { acceptCurrentSession, ACCOUNT_DATA_CLEARED } from "../utils/session";
import {
  closePage,
  type PageWrapper,
  renderInBrowserRouter,
  showBrowserRouter,
} from "./router";

type AppStore = typeof store;

function withStore(appStore: AppStore): PageWrapper {
  return function StoreProvider({ children }: { children: ReactNode }) {
    return <Provider store={appStore}>{children}</Provider>;
  };
}

/**
 * Adds the elements that `index.html` gives modals and toasts to render into, for the
 * current test.
 */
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
 * Empties every IndexedDB database. A connection opened without a schema sees all of
 * a database's tables, including the market caches that `LocalDatabase.clearAll`
 * keeps across accounts.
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
 * Puts the app's state back as a new browser profile has it: an empty store, nothing
 * in `localStorage`, `sessionStorage` or IndexedDB, and a document that accepts the
 * empty session, as `utils/session.ts` does when it loads.
 */
async function resetAppState(): Promise<void> {
  LocalDatabase.invalidateAccount();
  store.dispatch({ type: ACCOUNT_DATA_CLEARED });
  localStorage.clear();
  sessionStorage.clear();
  acceptCurrentSession();
  await clearIndexedDb();
}

/**
 * Renders `routes` at `initialPath` as the app renders its pages: on the browser's
 * history (see `renderInBrowserRouter`), beside the modal and toast roots of
 * `index.html`, with the app's store, which `Api` reports its toasts and plan upsell
 * to. Returns the router; `pressBack` and `getCurrentPath` act on it.
 *
 * The store, `localStorage`, `sessionStorage` and IndexedDB outlive a test, so when
 * the test ends they are put back as a new browser profile has them.
 */
export function renderInApp(
  routes: RouteObject[],
  { initialPath = "/" }: { initialPath?: string } = {},
): DataRouter {
  Api.connectStore(store.dispatch);
  onTestFinished(resetAppState);
  addPageRoots();
  return renderInBrowserRouter(routes, { initialPath, wrapper: withStore(store) });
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
  // In the order `index.tsx` loads them and then starts the app.
  const { store: newStore } = await import("../redux/store");
  const { default: routes } = await import("../router");
  const { default: NewApi } = await import("../utils/api");
  const { dropUiStateHash } = await import("../utils/router");
  dropUiStateHash();
  const router = createBrowserRouter(routes);
  NewApi.connectStore(newStore.dispatch);
  showBrowserRouter(router, { wrapper: withStore(newStore) });
  return { router, store: newStore };
}
