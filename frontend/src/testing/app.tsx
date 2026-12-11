import { render } from "@testing-library/react";
import { Provider } from "react-redux";
import { createMemoryRouter, type DataRouter, RouterProvider } from "react-router-dom";

import { store } from "../redux/store";
import myRouter from "../router";
import Api from "../utils/api";
import { setCurrentRouter } from "./router";

// Importing the app's router starts it on the test page's URL, as the app's load
// does. Only its route table is used here, so stop it from following the history.
myRouter.dispose();

/**
 * Renders the whole app at `initialPath`, as `index.tsx` does: the app's route table,
 * with its login check, and the app's store, which `Api` reports to. The router is a
 * memory router, so pages that read the browser's history, as `navigateBack` does,
 * see none (see `renderInBrowserRouter`); `pressBack` and `getCurrentPath` act on it.
 *
 * Before a page that needs login draws, the login check reads `account/me`. Answer it
 * with `stubFetch` (an account, or 401 for a logged-out user), or with a mocked
 * `Api.sendRequest`. The store is the app's own, so a test file that renders the app
 * more than once resets what it needs in between, for example by dispatching
 * `ACCOUNT_DATA_CLEARED`.
 */
export function renderApp(initialPath: string): DataRouter {
  Api.connectStore(store.dispatch);
  const router = createMemoryRouter(myRouter.routes, { initialEntries: [initialPath] });
  setCurrentRouter(router, "memory");
  render(
    <Provider store={store}>
      <RouterProvider router={router} />
    </Provider>,
  );
  return router;
}
