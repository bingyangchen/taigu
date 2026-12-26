import "@fontsource-variable/chiron-goround-tc";
import "./styles/base/index.scss";

import ReactDOM from "react-dom/client";
import { Provider } from "react-redux";
import { RouterProvider } from "react-router-dom";

import { createAppRouter } from "./appRouter";
import { removeStaticPageMeta } from "./components/PageMeta/PageMeta";
import { store } from "./redux/store";
import * as serviceWorkerRegistration from "./serviceWorkerRegistration";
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

serviceWorkerRegistration.register();
