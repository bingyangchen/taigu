import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { stubLoginState, TEST_ACCOUNT } from "../testing/account";
import { endRipples } from "../testing/animation";
import { renderApp } from "../testing/app";
import { reloadApp } from "../testing/appEnvironment";
import { DESKTOP_FIREFOX, openInBrowser } from "../testing/appInstall";
import { stubEmptyAccountData } from "../testing/emptyAccount";
import { stubFetch } from "../testing/fetch";
import { getCurrentPath } from "../testing/router";
import { DESKTOP, mockViewport, PHONE_PORTRAIT } from "../testing/viewport";

const user = userEvent.setup({ delay: null });

// jsdom has no element scrolling, which the pages use to restore their positions.
Element.prototype.scrollTo = () => {};

beforeEach(() => {
  mockViewport(DESKTOP);

  // The cookie the backend sets with the account; write requests carry it.
  document.cookie = "csrftoken=test-csrf-token";
});

afterEach(() => {
  document.cookie = "csrftoken=; expires=Thu, 01 Jan 1970 00:00:00 GMT";
});

/** What a crawler reads from the head: the title, robots, canonical URL and description. */
function getPageMeta(): {
  title: string;
  robots: string | undefined;
  canonical: string | undefined;
  description: string | undefined;
} {
  return {
    title: document.title,
    robots:
      document.head.querySelector('meta[name="robots"]')?.getAttribute("content") ??
      undefined,
    canonical:
      document.head.querySelector('link[rel="canonical"]')?.getAttribute("href") ??
      undefined,
    description:
      document.head
        .querySelector('meta[name="description"]')
        ?.getAttribute("content") ?? undefined,
  };
}

test("[PUB-R3.3] opens the privacy policy on the same screen from the settings page in the PWA", async () => {
  mockViewport({ ...PHONE_PORTRAIT, isPWA: true });
  const backend = stubFetch();
  stubLoginState(backend, TEST_ACCOUNT);
  const open = vi.spyOn(window, "open").mockImplementation(() => null);
  renderApp("/settings");

  await user.click(await screen.findByRole("button", { name: "隱私權政策" }));
  endRipples();

  expect(open).toHaveBeenCalledExactlyOnceWith("/privacy-policy", "_self");

  // `_self` loads the page in the same window, which jsdom does not do.
  window.history.pushState(null, "", "/privacy-policy");
  await reloadApp();
  expect(
    await screen.findByRole("heading", { level: 1, name: "隱私權政策" }),
  ).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "返回" }));

  await waitFor(() => expect(getCurrentPath()).toBe("/settings"));
  expect(await screen.findByRole("button", { name: "隱私權政策" })).toBeInTheDocument();
});

test("[PUB-R4.1] shows the privacy policy to a logged-out visitor", async () => {
  renderApp("/privacy-policy");

  expect(
    await screen.findByRole("heading", { level: 1, name: "隱私權政策" }),
  ).toBeInTheDocument();
  const firstSection = screen.getAllByRole("heading", { level: 2 })[0];
  expect(firstSection).toHaveTextContent("適用範圍");
  expect(firstSection.nextElementSibling).toHaveTextContent(
    "本隱私權政策適用於您在 Taigu 網站",
  );
  expect(getCurrentPath()).toBe("/privacy-policy");
});

function expectNotFoundPage(): void {
  expect(screen.getByText("404")).toBeInTheDocument();
  expect(
    screen.getByRole("heading", { level: 1, name: "找不到頁面" }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      "這個網址可能已失效或不存在。請返回首頁，重新查看投資總覽與台股紀錄。",
    ),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "返回首頁" })).toHaveAttribute("href", "/");
}

test.each([
  ["narrow", PHONE_PORTRAIT],
  ["wide", DESKTOP],
])(
  "[PUB-R5.1] shows the 404 page without the navigation in the %s layout",
  (_, viewport) => {
    mockViewport(viewport);
    stubLoginState(stubFetch(), null);

    renderApp("/abc");

    expectNotFoundPage();
    expect(getCurrentPath()).toBe("/abc");
    expect(
      screen.queryByRole("navigation", { name: "主選單" }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(1);
  },
);

test("[PUB-R5.2] returns from the 404 page to the dashboard", async () => {
  const backend = stubFetch();
  stubLoginState(backend, TEST_ACCOUNT);
  await stubEmptyAccountData(backend);
  renderApp("/records/abc");
  expectNotFoundPage();
  expect(getCurrentPath()).toBe("/records/abc");

  await user.click(screen.getByRole("link", { name: "返回首頁" }));

  expect(await screen.findByText("年化報酬率")).toBeInTheDocument();
  expect(getCurrentPath()).toBe("/");
  await waitFor(() =>
    expect(backend.requestsTo("get", "trade-records")).not.toEqual([]),
  );
});

test("[PUB-R6.1] declares the privacy policy's title, canonical URL and description", async () => {
  renderApp("/privacy-policy");
  await screen.findByRole("heading", { level: 1, name: "隱私權政策" });

  const meta = getPageMeta();
  expect(meta).toEqual({
    title: "隱私權政策 | Taigu",
    robots: undefined,
    canonical: "https://taigu.tw/privacy-policy",
    description: expect.any(String),
  });
  expect(meta.description).not.toBe("");
});

test("[PUB-R6.2] switches to the login page's title and noindex", async () => {
  openInBrowser(DESKTOP_FIREFOX);
  stubLoginState(stubFetch(), null);
  renderApp("/welcome");
  const header = await screen.findByRole("banner");
  expect(getPageMeta()).toMatchObject({
    title: expect.stringMatching(/^Taigu \| 台股記帳/),
    canonical: "https://taigu.tw/welcome",
  });

  await user.click(within(header).getByRole("link", { name: "登入" }));

  expect(getCurrentPath()).toBe("/login");
  await waitFor(() =>
    expect(getPageMeta()).toEqual({
      title: "登入 | Taigu",
      robots: "noindex",
      canonical: undefined,
      description: undefined,
    }),
  );
});
