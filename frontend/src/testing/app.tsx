import type { DataRouter } from "react-router-dom";

import routes from "../router";
import { loadLoggedInPages } from "../utils/loggedInPage";
import { renderInApp } from "./appEnvironment";

// The login check waits for this download, which fake timers cannot advance.
await loadLoggedInPages();

/**
 * Before a page that needs login draws, the app's login check reads `account/me`;
 * answer it with `stubLoginState` from `./account`, or with a mocked
 * `Api.sendRequest`.
 */
export function renderApp(initialPath: string): DataRouter {
  return renderInApp(routes, { initialPath });
}
