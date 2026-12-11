import { Dexie } from "dexie";
import type { DataRouter, RouteObject } from "react-router-dom";
import { onTestFinished } from "vitest";

import { store } from "../redux/store";
import LocalDatabase from "../storage/localDatabase";
import Api from "../utils/api";
import { acceptCurrentSession, ACCOUNT_DATA_CLEARED } from "../utils/session";
import { renderInBrowserRouter } from "./router";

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
 * Puts the app's state back as a newly opened tab finds it: an empty store, nothing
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
 * history (see `renderInBrowserRouter`), with the app's store, which `Api` reports
 * its toasts and plan upsell to. Returns the router; `pressBack` and
 * `getCurrentPath` act on it.
 *
 * The store, `localStorage`, `sessionStorage` and IndexedDB outlive a test, so when
 * the test ends they are put back as a newly opened tab finds them.
 */
export function renderInApp(
  routes: RouteObject[],
  { initialPath = "/" }: { initialPath?: string } = {},
): DataRouter {
  Api.connectStore(store.dispatch);
  onTestFinished(resetAppState);
  return renderInBrowserRouter(routes, { initialPath, store });
}
