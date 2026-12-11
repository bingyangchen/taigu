import { Dexie } from "dexie";
import type { DataRouter } from "react-router-dom";
import { onTestFinished } from "vitest";

import { store } from "../redux/store";
import myRouter from "../router";
import LocalDatabase from "../storage/localDatabase";
import Api from "../utils/api";
import { ACCOUNT_DATA_CLEARED } from "../utils/session";
import { renderInBrowserRouter } from "./router";

// Importing the app's router starts it on the test page's URL, as the app's load
// does. Only its route table is used here, so stop it from following the history.
myRouter.dispose();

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
 * Renders the whole app at `initialPath`, as `index.tsx` does: the app's route table,
 * with its login check, on the browser's history (see `renderInBrowserRouter`), and
 * the app's store, which `Api` reports to. Returns the router; `pressBack` and
 * `getCurrentPath` act on it.
 *
 * Before a page that needs login draws, the login check reads `account/me`. Answer it
 * with `stubLoginState` from `./account`, or with a mocked `Api.sendRequest`.
 *
 * The store, `localStorage`, `sessionStorage` and IndexedDB outlive a test, so when
 * the test ends they are emptied, as a logout empties them, for the next test.
 */
export function renderApp(initialPath: string): DataRouter {
  Api.connectStore(store.dispatch);
  onTestFinished(async () => {
    LocalDatabase.invalidateAccount();
    store.dispatch({ type: ACCOUNT_DATA_CLEARED });
    localStorage.clear();
    sessionStorage.clear();
    await clearIndexedDb();
  });
  return renderInBrowserRouter(myRouter.routes, { initialPath, store });
}
