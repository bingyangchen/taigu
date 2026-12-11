import { createBrowserRouter, type DataRouter } from "react-router-dom";

import routes from "./router";
import { UI_STATE_HASHES } from "./utils/router";

/**
 * Puts the app's route table in a router on the browser's history, as the app does
 * on load. UI state resets on load, so its history marker goes before the router
 * reads the URL, such as the modal's hash a reload keeps after Back from ECPay's
 * payment page (macOS Chrome, version not recorded). Other hashes stay.
 */
export function createAppRouter(): DataRouter {
  const { hash, pathname, search } = window.location;
  if (UI_STATE_HASHES.includes(hash)) {
    window.history.replaceState(window.history.state, "", `${pathname}${search}`);
  }
  return createBrowserRouter(routes);
}
