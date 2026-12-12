import type { DataRouter } from "react-router-dom";

import routes from "../router";
import { renderInApp } from "./appEnvironment";

/**
 * Before a page that needs login draws, the app's login check reads `account/me`;
 * answer it with `stubLoginState` from `./account`, or with a mocked
 * `Api.sendRequest`.
 */
export function renderApp(initialPath: string): DataRouter {
  return renderInApp(routes, { initialPath });
}
