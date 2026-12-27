import "@fontsource-variable/chiron-goround-tc";
import "./styles/base/index.scss";

import ReactDOM from "react-dom/client";
import { Provider } from "react-redux";
import { RouterProvider } from "react-router-dom";

import { createAppRouter } from "./appRouter";
import { removeStaticPageMeta } from "./components/PageMeta/PageMeta";
import { store } from "./redux/store";
import { reloadOnServiceWorkerUpdate } from "./serviceWorkerRegistration";
import Api from "./utils/api";
import { listenForInstallPrompt } from "./utils/appInstall";
import { SESSION_VERSION_KEY } from "./utils/session";

const router = createAppRouter();

Api.connectStore(store.dispatch);

window.addEventListener("storage", (event) => {
  if (event.key === SESSION_VERSION_KEY) {
    Api.clearAccountMemory();
    window.location.replace("/login");
  }
});

removeStaticPageMeta();
listenForInstallPrompt();

// Not `hydrateRoot`, though public pages arrive as prerendered HTML. Hydrating needs the
// first render to match that HTML exactly, and some content changes with time, such as
// the year in the footer, which would differ from the build's after New Year. The cost is
// that the welcome page's entrance animations play again. Full discussion in
// docs/plans/archive/0010-frontend-vite-migration.md.
const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);

root.render(
  <Provider store={store}>
    <RouterProvider
      router={router}
      // React logs what a page throws, but nothing logs what a loader throws.
      onError={(error) => console.error(error)}
    />
  </Provider>,
);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
declare const navigator: Navigator & Record<"virtualKeyboard", any>;

if ("virtualKeyboard" in navigator) {
  navigator.virtualKeyboard.overlaysContent = true;
}

reloadOnServiceWorkerUpdate();
