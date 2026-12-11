import type { DataRouter } from "react-router-dom";

import myRouter from "../router";
import { renderInApp } from "./appEnvironment";

// Importing the app's router starts it on the test page's URL, as the app's load
// does. Only its route table is used here, so stop it from following the history.
myRouter.dispose();

/**
 * Renders the whole app at `initialPath`, as `index.tsx` does: the app's route table,
 * with its login check, through `renderInApp`. Before a page that needs login draws,
 * the login check reads `account/me`; answer it with `stubLoginState` from
 * `./account`, or with a mocked `Api.sendRequest`.
 */
export function renderApp(initialPath: string): DataRouter {
  return renderInApp(myRouter.routes, { initialPath });
}
