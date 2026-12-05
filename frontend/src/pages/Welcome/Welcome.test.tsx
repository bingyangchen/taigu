import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider } from "react-redux";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";

import { store } from "../../redux/store";
import {
  ANDROID_CHROME,
  IPHONE_SAFARI,
  openInBrowser,
  sendInstallPromptEvent,
} from "../../testing/appInstall";
import { mockViewport, PHONE_PORTRAIT } from "../../testing/viewport";
import { listenForInstallPrompt } from "../../utils/appInstall";
import Overview from "../Settings/Overview/Overview";
import Welcome from "./Welcome";

vi.mock("../../utils/api", () => ({
  ApiError: class extends Error {},
  default: { sendRequest: vi.fn() },
}));

const user = userEvent.setup({ delay: null });

class NoopObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
  takeRecords(): [] {
    return [];
  }
}

beforeAll(() => {
  listenForInstallPrompt();
  // jsdom has neither; the welcome page's animations start from them.
  Object.assign(window, {
    IntersectionObserver: NoopObserver,
    ResizeObserver: NoopObserver,
  });
});

beforeEach(() => {
  mockViewport(PHONE_PORTRAIT);
});

function renderPages(initialPath: string): ReturnType<typeof createMemoryRouter> {
  const router = createMemoryRouter(
    [
      { path: "/welcome", element: <Welcome /> },
      { path: "/login", element: <p>登入頁</p> },
      { path: "/settings", element: <Overview /> },
    ],
    { initialEntries: [initialPath] },
  );
  render(
    <Provider store={store}>
      <RouterProvider router={router} />
    </Provider>,
  );
  return router;
}

function getHeader(): HTMLElement {
  return screen.getByRole("banner");
}

function getHero(): HTMLElement {
  return screen.getByRole("heading", { level: 1 }).closest("section") as HTMLElement;
}

test("[PUB-R1.2] shows 安裝 beside 登入 where Taigu can be installed directly", async () => {
  openInBrowser(ANDROID_CHROME);
  sendInstallPromptEvent();
  const router = renderPages("/welcome");

  const header = getHeader();
  expect(within(header).getByRole("button", { name: "安裝" })).toBeInTheDocument();
  expect(
    within(getHero()).getByRole("button", { name: "安裝 Taigu" }),
  ).toBeInTheDocument();

  await user.click(within(header).getByRole("link", { name: "登入" }));

  expect(router.state.location.pathname).toBe("/login");
  expect(screen.getByText("登入頁")).toBeInTheDocument();
});

test("[PUB-R1.3] opens the step guide from the header in Safari on the iPhone", async () => {
  openInBrowser(IPHONE_SAFARI);
  renderPages("/welcome");

  const header = getHeader();
  expect(within(header).getByRole("link", { name: "登入" })).toBeInTheDocument();
  expect(
    within(getHero()).getByRole("link", { name: "開始免費使用" }),
  ).toBeInTheDocument();

  await user.click(within(header).getByRole("button", { name: "安裝" }));

  expect(await screen.findByRole("dialog", { name: "加入主畫面" })).toBeInTheDocument();
});

test("[INSTALL-R1.6] offers no install in a tab once Taigu is installed", async () => {
  // Chrome sends no beforeinstallprompt while Taigu is installed.
  openInBrowser(ANDROID_CHROME);
  const router = renderPages("/settings");
  expect(screen.getByText("隱私權政策")).toBeInTheDocument();
  expect(screen.queryByText("安裝 Taigu")).not.toBeInTheDocument();

  await act(async () => {
    await router.navigate("/welcome");
  });

  const header = getHeader();
  expect(
    within(header).queryByRole("button", { name: "安裝" }),
  ).not.toBeInTheDocument();
  expect(within(header).getByRole("link", { name: "登入" })).toBeInTheDocument();
  expect(
    within(getHero()).getByRole("link", { name: "開始免費使用" }),
  ).toBeInTheDocument();
});
