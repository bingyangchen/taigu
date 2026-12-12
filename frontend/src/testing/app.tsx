import type { DataRouter } from "react-router-dom";

import routes from "../router";
import { renderInApp } from "./appEnvironment";

/**
 * Renders the whole app at `initialPath`, as `index.tsx` does: the app's route table,
 * with its login check, through `renderInApp`. Before a page that needs login draws,
 * the login check reads `account/me`; answer it with `stubLoginState` from
 * `./account`, or with a mocked `Api.sendRequest`.
 */
export function renderApp(initialPath: string): DataRouter {
  return renderInApp(routes, { initialPath });
}
