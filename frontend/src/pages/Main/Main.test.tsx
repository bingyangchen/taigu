import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider } from "react-redux";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";

import imgPersonFill from "../../assets/person-fill.svg";
import { updateAccountInfo } from "../../redux/slices/AccountSlice";
import { store } from "../../redux/store";
import {
  DESKTOP,
  mockViewport,
  PHONE_PORTRAIT,
  type Viewport,
} from "../../testing/viewport";
import Main from "./Main";

const user = userEvent.setup();

// The account never loads, so the page stays on its shell.
vi.mock("../../utils/api", () => ({
  default: { sendRequest: vi.fn(() => new Promise(() => {})) },
}));
vi.mock("../../storage/localDatabase");

beforeAll(() => {
  const observer = class {
    public observe(): void {}
    public unobserve(): void {}
    public disconnect(): void {}
  };
  Object.assign(window, { IntersectionObserver: observer, ResizeObserver: observer });
  const toastRoot = document.createElement("div");
  toastRoot.id = "toast-root";
  document.body.append(toastRoot);
});

beforeEach(() => window.localStorage.clear());

function renderMain(viewport: Viewport) {
  const viewportControl = mockViewport(viewport);
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route path="/" element={<Main />}>
            <Route index element={<div>儀表板內容</div>} />
            <Route path="market" element={<div>市場內容</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </Provider>,
  );
  return {
    resize: (next: Partial<Viewport>) => act(() => viewportControl.resize(next)),
  };
}

// The bottom navigation bar is the only navigation with a link to the account.
const bottomNavigationBar = () => screen.queryByRole("link", { name: "帳號" });
const sidebarSearch = () => screen.queryByRole("button", { name: "搜尋" });
const collapseButton = () => screen.queryByRole("button", { name: /側邊欄/u });

// In the icon rail a tab's name is only its accessible name, not its visible text.
function expectSidebarShowsIconsOnly(iconsOnly: boolean): void {
  const marketTab = screen.getByRole("link", { name: "市場" });
  if (iconsOnly) expect(marketTab).toHaveAttribute("aria-label", "市場");
  else expect(marketTab).not.toHaveAttribute("aria-label");
}

test("[NAV-R2.1] shows the bottom navigation bar on a phone held upright", () => {
  renderMain(PHONE_PORTRAIT);

  expect(bottomNavigationBar()).toBeInTheDocument();
  expect(sidebarSearch()).not.toBeInTheDocument();
});

test("[NAV-R2.2] shows the icon rail on a tablet held upright", () => {
  renderMain({ width: 768, height: 1024, canHover: false });

  expect(sidebarSearch()).toBeInTheDocument();
  expectSidebarShowsIconsOnly(true);
  expect(collapseButton()).not.toBeInTheDocument();
  expect(bottomNavigationBar()).not.toBeInTheDocument();
});

test("[NAV-R2.3] shows the bottom navigation bar on a phone held sideways", () => {
  renderMain({ width: 844, height: 390, canHover: false });

  expect(bottomNavigationBar()).toBeInTheDocument();
  expect(sidebarSearch()).not.toBeInTheDocument();
});

test("[NAV-R2.4] switches the navigation where the width crosses 600px", () => {
  const { resize } = renderMain(DESKTOP);

  resize({ width: 599 });
  expect(bottomNavigationBar()).toBeInTheDocument();
  expect(sidebarSearch()).not.toBeInTheDocument();

  resize({ width: 600 });
  expect(bottomNavigationBar()).not.toBeInTheDocument();
  expect(sidebarSearch()).toBeInTheDocument();
  expectSidebarShowsIconsOnly(true);
});

test("[NAV-R1.6] keeps the collapsed state out of the narrow layout", () => {
  window.localStorage.setItem("main-nav-collapsed", "1");
  const { resize } = renderMain(PHONE_PORTRAIT);
  expect(bottomNavigationBar()).toBeInTheDocument();
  expect(sidebarSearch()).not.toBeInTheDocument();
  expect(collapseButton()).not.toBeInTheDocument();

  resize(DESKTOP);

  expectSidebarShowsIconsOnly(true);
  expect(collapseButton()).toHaveAttribute("aria-expanded", "false");
});

test("[NAV-R1.7] shows the collapse button from 960px", () => {
  const { resize } = renderMain({ width: 960, height: 800 });
  expectSidebarShowsIconsOnly(false);

  resize({ width: 959 });
  expectSidebarShowsIconsOnly(true);
  expect(collapseButton()).not.toBeInTheDocument();
  expect(window.localStorage.getItem("main-nav-collapsed")).toBeNull();

  resize({ width: 960 });
  expectSidebarShowsIconsOnly(false);
  expect(collapseButton()).toHaveAttribute("aria-expanded", "true");
});

test("[REC-R10.3] opens the add menu from the icon rail", async () => {
  renderMain({ width: 768, height: 1024, canHover: false });

  await user.click(screen.getByRole("button", { name: "新增" }));

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "新增交易紀錄" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "新增買賣計畫" })).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "新增現金股利" }));

  const dialog = await screen.findByRole("dialog");
  expect(
    within(dialog).getByRole("heading", { name: "新增現金股利" }),
  ).toBeInTheDocument();
  expect(screen.getByText("儀表板內容")).toBeInTheDocument();
});

test("[REC-R10.4] opens the add menu from the sidebar the user collapsed", async () => {
  window.localStorage.setItem("main-nav-collapsed", "1");
  renderMain(DESKTOP);

  await user.click(screen.getByRole("button", { name: "新增" }));

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "新增交易紀錄" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "新增現金股利" })).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "新增買賣計畫" }));

  const dialog = await screen.findByRole("dialog");
  expect(
    within(dialog).getByRole("heading", { name: "新增買賣計畫" }),
  ).toBeInTheDocument();
});

test("[ACCT-R9.3] shows the default avatar once the avatar is cleared", () => {
  // The settings page's part of the result is a manual check.
  const saveAvatar = (avatarUrl: string): void => {
    const account = { ...store.getState().account, avatar_url: avatarUrl };
    const request = { username: account.username, avatar_url: avatarUrl };
    act(() => {
      store.dispatch(updateAccountInfo.pending("save-avatar", request));
      store.dispatch(updateAccountInfo.fulfilled(account, "save-avatar", request));
    });
  };
  const avatarIn = (container: HTMLElement): HTMLElement =>
    within(container).getByRole("presentation", { hidden: true });
  saveAvatar("https://example.com/avatar.png");
  const { resize } = renderMain(DESKTOP);
  const profileLink = (): HTMLElement =>
    screen.getByRole("link", { name: /查看帳號與設定/u });
  expect(avatarIn(profileLink())).toHaveAttribute(
    "src",
    "https://example.com/avatar.png",
  );

  saveAvatar("");

  expect(avatarIn(profileLink())).toHaveAttribute("src", imgPersonFill);
  resize(PHONE_PORTRAIT);
  expect(avatarIn(bottomNavigationBar() as HTMLElement)).toHaveAttribute(
    "src",
    imgPersonFill,
  );
});

test("publishes a bounce past the bottom as the end of the scrollable range", async () => {
  renderMain(PHONE_PORTRAIT);
  expect(store.getState().mainPage).toMatchObject({ isScrollTopRestored: true });
  const scrollingElement = document.documentElement;
  const restoreGeometry = mockDocumentScroll(scrollingElement, {
    scrollHeight: 2000,
    clientHeight: 800,
    scrollY: 1300,
  });

  try {
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });

    // iOS reports the rubber-band bounce past the end as a position beyond it, and
    // its way back must not read as scrolling up.
    await vi.waitFor(() =>
      expect(store.getState().mainPage).toMatchObject({
        scrollTop: 1200,
        isScrollTopRestored: false,
      }),
    );
  } finally {
    restoreGeometry();
  }
});

test("publishes the position restored on a page change as restored", async () => {
  renderMain(PHONE_PORTRAIT);
  const restoreGeometry = mockDocumentScroll(document.documentElement, {
    scrollHeight: 2000,
    clientHeight: 800,
    scrollY: 600,
  });
  // Leaving a scrolled page looks for a row to anchor the saved position to.
  Object.defineProperty(document, "elementsFromPoint", {
    configurable: true,
    value: () => [],
  });
  const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(((
    options: ScrollToOptions,
  ) => {
    Object.defineProperty(window, "scrollY", {
      configurable: true,
      value: options.top ?? 0,
    });
  }) as typeof window.scrollTo);

  try {
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });
    await vi.waitFor(() =>
      expect(store.getState().mainPage).toMatchObject({
        scrollTop: 600,
        isScrollTopRestored: false,
      }),
    );

    await user.click(screen.getByRole("link", { name: "市場" }));

    // The jump from the previous page's position is not a scroll, so the search box
    // on a list page must not read it as one.
    expect(screen.getByText("市場內容")).toBeInTheDocument();
    expect(store.getState().mainPage).toMatchObject({
      scrollTop: 0,
      isScrollTopRestored: true,
    });
  } finally {
    scrollTo.mockRestore();
    delete (document as { elementsFromPoint?: unknown }).elementsFromPoint;
    restoreGeometry();
  }
});

function mockDocumentScroll(
  scrollingElement: HTMLElement,
  geometry: { scrollHeight: number; clientHeight: number; scrollY: number },
): () => void {
  const overrides: [object, string, unknown][] = [
    [document, "scrollingElement", scrollingElement],
    [scrollingElement, "scrollHeight", geometry.scrollHeight],
    [scrollingElement, "clientHeight", geometry.clientHeight],
    [window, "scrollY", geometry.scrollY],
  ];
  const originals = overrides.map(
    ([target, key]) =>
      [target, key, Object.getOwnPropertyDescriptor(target, key)] as const,
  );
  for (const [target, key, value] of overrides) {
    Object.defineProperty(target, key, { configurable: true, value });
  }
  return () => {
    for (const [target, key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(target, key, descriptor);
      else delete (target as Record<string, unknown>)[key];
    }
  };
}
