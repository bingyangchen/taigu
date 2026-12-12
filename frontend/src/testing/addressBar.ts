import type { DataRouter } from "react-router-dom";

import type { store } from "../redux/store";
import { reloadApp } from "./appEnvironment";

/**
 * Loads `path` in the tab, as typing it in the address bar or a redirect from another
 * site does. Returns the new router and store, as `reloadApp` does.
 */
export async function openUrl(
  path: string,
): Promise<{ router: DataRouter; store: typeof store }> {
  window.history.pushState(null, "", path);
  return await reloadApp();
}
