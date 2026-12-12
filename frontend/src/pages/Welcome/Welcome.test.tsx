import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DataRouter } from "react-router-dom";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";

import { renderInApp } from "../../testing/appEnvironment";
import {
  ANDROID_CHROME,
  IPHONE_SAFARI,
  openInBrowser,
  sendInstallPromptEvent,
} from "../../testing/appInstall";
import { mockViewport, PHONE_PORTRAIT } from "../../testing/viewport";
import { listenForInstallPrompt } from "../../utils/appInstall";
import Overview from "../Settings/Overview/Overview";
import TermsOfService from "../TermsOfService/TermsOfService";
import Welcome from "./Welcome";

vi.mock("../../utils/api", () => ({
  ApiError: class extends Error {},
  default: { connectStore: vi.fn(), sendRequest: vi.fn() },
}));

const user = userEvent.setup({ delay: null });

beforeAll(() => {
  listenForInstallPrompt();
});

beforeEach(() => {
  mockViewport(PHONE_PORTRAIT);
});

function renderPages(initialPath: string): DataRouter {
  return renderInApp(
    [
      { path: "/welcome", element: <Welcome /> },
      { path: "/login", element: <p>登入頁</p> },
      { path: "/settings", element: <Overview /> },
      { path: "/terms-of-service", element: <TermsOfService /> },
    ],
    { initialPath },
  );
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

const getPlanCard = (plan: "Standard" | "Free"): HTMLElement =>
  screen.getByRole("article", { name: plan });

const getListedItems = (card: HTMLElement): (string | null)[] =>
  within(card)
    .getAllByRole("listitem")
    .map((item) => item.textContent);

test("[PUB-R2.1] shows the prices, quotas and quote intervals of both plans", () => {
  renderPages("/welcome");

  const standard = getPlanCard("Standard");
  expect(standard).toHaveTextContent("NT$65/月");
  expect(standard).toHaveTextContent("或 NT$700 / 年");
  expect(getListedItems(standard)).toContain("行情約每 30 秒更新");

  const free = getPlanCard("Free");
  expect(free).toHaveTextContent("NT$0");
  expect(getListedItems(free)).toEqual([
    "交易紀錄 + 現金股利：20 筆",
    "買賣計畫：10 筆",
    "持股：10 檔",
    "關注：10 檔",
    "行情約每 10 分鐘更新",
  ]);
});

const getFooter = (): HTMLElement => screen.getByRole("contentinfo");

test("[PUB-R3.1] opens the privacy policy in a new tab from a browser", async () => {
  const router = renderPages("/welcome");
  const link = within(getFooter()).getByRole("link", { name: "隱私權政策" });

  expect(link).toHaveAttribute("href", "/privacy-policy");
  expect(link).toHaveAttribute("target", "_blank");
  await user.click(link);

  expect(router.state.location.pathname).toBe("/welcome");
});

test("[PUB-R3.2] opens the terms of service on the same screen in the PWA", async () => {
  mockViewport({ ...PHONE_PORTRAIT, isPWA: true });
  const router = renderPages("/welcome");
  const link = within(getFooter()).getByRole("link", { name: "服務條款" });
  expect(link).toHaveAttribute("target", "_self");

  await user.click(link);

  expect(router.state.location.pathname).toBe("/terms-of-service");
  expect(
    screen.getByRole("heading", { level: 1, name: "服務條款" }),
  ).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "返回" }));

  await waitFor(() => expect(router.state.location.pathname).toBe("/welcome"));
  expect(await screen.findByRole("article", { name: "Standard" })).toBeInTheDocument();
});

test("[PUB-R11.1] opens Instagram in a new tab on a phone", async () => {
  const router = renderPages("/welcome");
  const link = within(getFooter()).getByRole("link", { name: "Taigu 的 Instagram" });

  expect(link).toHaveAttribute("href", "https://www.instagram.com/taigu.tw/");
  expect(link).toHaveAttribute("target", "_blank");
  expect(link.getAttribute("rel")?.split(" ")).toContain("noopener");
  await user.click(link);

  expect(router.state.location.pathname).toBe("/welcome");
});
