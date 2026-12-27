// The service worker and the reload are stand-ins (`stubServiceWorker`,
// `recordPageExits`): `finishDownload` is the moment the browser has downloaded a newer
// version, and a reload that a test goes on after is `reloadApp`.
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DataRouter } from "react-router-dom";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { STANDARD_ACCOUNT, stubLoginState, TEST_ACCOUNT } from "../testing/account";
import {
  type AccountRecords,
  makeQuote,
  renderAppWithRecords,
  waitForMainToLoad,
} from "../testing/accountRecords";
import { getToasts } from "../testing/accountScreens";
import { endAnimation, endRipples } from "../testing/animation";
import { renderApp } from "../testing/app";
import { reloadApp } from "../testing/appEnvironment";
import { advanceFakeTime } from "../testing/fakeTime";
import {
  type FetchStub,
  FRONTEND_TOO_OLD,
  holdAnswer,
  stubFetch,
} from "../testing/fetch";
import {
  answerAuthorizationUrl,
  AUTHORIZATION_URL,
  GOOGLE_RESULT,
} from "../testing/googleAuthorization";
import { answerLogout, logOut } from "../testing/logout";
import { stubAppBackend } from "../testing/mainStartup";
import { mockNetworkStatus } from "../testing/network";
import { recordPageExits } from "../testing/pageExit";
import {
  BUY_2330,
  chooseStock,
  field,
  openFromSpeedDial,
  openSidebarMenuItem,
} from "../testing/recordPages";
import { getCurrentPath, pressBack } from "../testing/router";
import { stubServiceWorker } from "../testing/serviceWorkerContainer";
import {
  DESKTOP,
  mockViewport,
  PHONE_PORTRAIT,
  type Viewport,
} from "../testing/viewport";
import type { Account } from "../types";

vi.mock("../components/HistoricalPriceLineChart/HistoricalPriceLineChart", () => ({
  default: () => null,
}));
vi.mock("../components/StockIntradayLineChart/StockIntradayLineChart", () => ({
  default: () => null,
}));

const TOO_OLD_MESSAGE = FRONTEND_TOO_OLD.body.message;
const MINUTE = 60_000;
const REFRESH_INTERVAL_MS =
  STANDARD_ACCOUNT.subscription.market_refresh_interval_seconds * 1000;

const user = userEvent.setup({ delay: null });

let serviceWorker: ReturnType<typeof stubServiceWorker>;
let pageExits: string[];
let backend: FetchStub;
let router: DataRouter;

const urlOf = (path: string): string => `${window.location.origin}${path}`;

beforeEach(() => {
  serviceWorker = stubServiceWorker();
  pageExits = recordPageExits();
});

/** The database runs on `setImmediate`, which stays real. */
function useFakeClock(): void {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
    now: new Date("2026-11-24T10:00:00+08:00"),
  });
}

/** Renders the app at `path` without waiting for the page. Cloudflare Pages answers. */
function startApp(
  path: string,
  options: { viewport?: Viewport; account?: Account } & AccountRecords = {},
): void {
  ({ router, backend } = renderAppWithRecords(path, {
    viewport: DESKTOP,
    tradeRecords: [BUY_2330],
    quotes: { "2330": makeQuote("2330", 1000) },
    ...options,
  }));
  backend.on("get", "/service-worker.js", {});
}

async function openApp(...args: Parameters<typeof startApp>): Promise<void> {
  startApp(...args);
  await waitForMainToLoad();
}

/** The reload that the page asked for, which `pageExits` has recorded. */
async function finishReload(): Promise<void> {
  const { router: newRouter, store } = await reloadApp();
  router = newRouter;
  if (getCurrentPath().startsWith("/settings")) return;
  await waitForMainToLoad(store);
}

async function goTo(path: string): Promise<void> {
  await act(() => router.navigate(path));
}

async function clickLink(name: string): Promise<void> {
  await user.click(await screen.findByRole("link", { name }));
  act(() => endRipples());
}

// Vitest runs in Node.js, whose types tsconfig.json leaves out on purpose.
declare function setImmediate(callback: () => void): void;

/** Lets the requests and the decisions that are under way finish, without a clock. */
async function settle(): Promise<void> {
  for (let round = 0; round < 20; round++) {
    await act(() => new Promise<void>((resolve) => setImmediate(resolve)));
  }
}

const countIndexRequests = (): number =>
  backend.requestsTo("get", "market/market-index").length;

/** Until the page has sent its next scheduled quote requests and handled the answers. */
async function waitForMarketRefresh(): Promise<void> {
  const count = countIndexRequests();
  await advanceFakeTime(REFRESH_INTERVAL_MS);
  await waitFor(() => expect(countIndexRequests()).toBeGreaterThan(count));
  await settle();
}

async function fillTradeRecord(): Promise<void> {
  await chooseStock(user, "2330");
  await user.type(field("成交股數"), "1000");
  await user.type(field("成交單價"), "600");
}

describe("checking for a new version", () => {
  test("[UPDATE-R1.1] checks every minute, and does not reload when it has downloaded one", async () => {
    useFakeClock();
    await openApp("/");
    const { update } = serviceWorker.registration;
    update.mockClear();

    await advanceFakeTime(2 * MINUTE);
    serviceWorker.finishDownload();
    await advanceFakeTime(5 * MINUTE);

    expect(update).toHaveBeenCalledTimes(7);
    expect(pageExits).toEqual([]);
  });

  test("[UPDATE-R1.6] checks at once when the user returns to Taigu", async () => {
    await openApp("/", { viewport: PHONE_PORTRAIT });
    expect(serviceWorker.registration.update).not.toHaveBeenCalled();

    document.dispatchEvent(new Event("visibilitychange"));
    await settle();

    expect(serviceWorker.registration.update).toHaveBeenCalledTimes(1);
  });

  test("[UPDATE-R1.4] changes pages without a reload when there is no new version", async () => {
    useFakeClock();
    await openApp("/");
    await advanceFakeTime(5 * MINUTE);

    await clickLink("市場");

    await waitFor(() => expect(getCurrentPath()).toBe("/market"));
    expect(pageExits).toEqual([]);
  });

  test("[UPDATE-R1.5] changes pages without a reload after the first service worker is installed", async () => {
    serviceWorker = stubServiceWorker({ isControlled: false });
    mockViewport(DESKTOP);
    backend = stubAppBackend({ loggedInAs: TEST_ACCOUNT });
    stubLoginState(backend, null);
    backend.on("post", "account/google-login", () => {
      stubLoginState(backend, TEST_ACCOUNT);
      return {};
    });
    router = renderApp(`/login?${GOOGLE_RESULT}`);
    await waitFor(() => expect(getCurrentPath()).toBe("/"));
    await waitForMainToLoad();
    serviceWorker.finishDownload();

    await clickLink("市場");

    await waitFor(() => expect(getCurrentPath()).toBe("/market"));
    expect(pageExits).toEqual([]);
  });
});

describe("reloading into a downloaded version", () => {
  test("[UPDATE-R2.1] opens the page the user goes to with one reload", async () => {
    await openApp("/market");
    serviceWorker.finishDownload();
    expect(pageExits).toEqual([]);

    await user.click(await screen.findByRole("button", { name: /^台積電2330/u }));
    act(() => endRipples());

    await waitFor(() => expect(pageExits).toEqual([urlOf("/market/holding/2330")]));
    await finishReload();
    expect(
      await screen.findByRole("heading", { level: 1, name: "台積電" }),
    ).toBeInTheDocument();
    expect(pageExits).toHaveLength(1);
  });

  test("[UPDATE-R2.2] keeps the editor while the user fills it in, and reloads on the next page change", async () => {
    useFakeClock();
    await openApp("/");
    const dialog = await openSidebarMenuItem(user, "新增交易紀錄");
    await user.type(field("成交股數"), "1000");

    serviceWorker.finishDownload();
    await advanceFakeTime(10 * MINUTE);
    expect(field("成交股數")).toHaveValue("1,000");
    await user.type(within(dialog).getByRole("combobox"), "2330");
    await advanceFakeTime(1000);
    await user.click(await screen.findByRole("option", { name: /2330/u }));
    await user.type(field("成交單價"), "600");
    await user.click(within(dialog).getByRole("button", { name: "新增買進紀錄" }));
    await user.click(await screen.findByRole("button", { name: "完成" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(backend.requestsTo("post", "trade-records")).toHaveLength(1);
    expect(pageExits).toEqual([]);

    await clickLink("市場");

    await waitFor(() => expect(pageExits).toEqual([urlOf("/market")]));
  });

  test("[UPDATE-R2.3] goes back to the last page, with its options at their defaults", async () => {
    startApp("/market");
    backend.on("get", "favorites", { body: { data: ["2330"] } });
    await waitForMainToLoad();
    await user.click(await screen.findByRole("tab", { name: "關注" }));
    await user.type(screen.getByRole("textbox", { name: "搜尋股票" }), "積");
    serviceWorker.finishDownload();
    await user.click(await screen.findByRole("button", { name: /^台積電2330/u }));
    act(() => endRipples());
    await waitFor(() => expect(pageExits).toHaveLength(1));
    await finishReload();

    await pressBack();

    await waitFor(() => expect(getCurrentPath()).toBe("/market"));
    expect(await screen.findByRole("tab", { name: "持股" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("textbox", { name: "搜尋股票" })).toHaveValue("");
  });

  test("[UPDATE-R2.4] waits until the backend has answered what the user did", async () => {
    await openApp("/market/2330");
    serviceWorker.finishDownload();
    const answer = holdAnswer(backend, "post", "favorites/2330");
    await user.click(await screen.findByRole("button", { name: "加入關注" }));

    await goTo("/market");
    await settle();
    expect(getCurrentPath()).toBe("/market");
    expect(pageExits).toEqual([]);

    await answer({ body: { sid: "2330" } });
    await settle();
    expect(pageExits).toEqual([]);
    await goTo("/records");
    expect(pageExits).toEqual([urlOf("/records")]);
  });

  test("[UPDATE-R2.5] lets the user see that the issue report was sent", async () => {
    useFakeClock();
    startApp("/settings", { viewport: PHONE_PORTRAIT });
    backend.on("post", "issue-reports", { body: { id: 1 } });
    await user.click(await screen.findByRole("button", { name: "問題回報" }));
    act(() => endRipples());
    await user.type(await screen.findByRole("textbox"), "圖表沒有更新");
    serviceWorker.finishDownload();

    await user.click(screen.getByRole("button", { name: "送出" }));

    await waitFor(() => expect(getCurrentPath()).toBe("/settings"));
    expect(getToasts()).toEqual([["status", "問題回報已送出，感謝你的回饋。"]]);
    await settle();
    expect(pageExits).toEqual([]);

    await advanceFakeTime(5000);
    endAnimation(screen.getByRole("status"));
    await goTo("/");
    expect(pageExits).toEqual([urlOf("/")]);
  });

  test("[UPDATE-R2.6] keeps what it has read while there is no network", async () => {
    const network = mockNetworkStatus();
    await openApp("/records", {
      tradePlans: [
        {
          id: 7,
          sid: "2317",
          company_name: "鴻海",
          plan_type: "buy",
          target_price: 100,
          target_quantity: 1000,
        },
      ],
    });
    serviceWorker.finishDownload();
    network.setOnline(false);
    backend.setReachable(false);

    await goTo("/plans");
    expect(await screen.findByRole("button", { name: /鴻海/u })).toBeInTheDocument();
    await settle();
    expect(pageExits).toEqual([]);

    network.setOnline(true);
    backend.setReachable(true);
    await goTo("/records");
    expect(pageExits).toEqual([urlOf("/records")]);
  });

  test("[UPDATE-R2.7] reloads at once before the page is drawn", async () => {
    startApp("/records?sid=2330");
    const answer = holdAnswer(backend, "get", "account/me");
    await waitFor(() =>
      expect(backend.requestsTo("get", "account/me")).toHaveLength(1),
    );

    serviceWorker.finishDownload();

    await waitFor(() => expect(pageExits).toEqual([urlOf("/records?sid=2330")]));
    const requestCount = backend.requests.length;
    await answer({ body: TEST_ACCOUNT });
    await settle();
    expect(backend.requests).toHaveLength(requestCount);
    stubLoginState(backend, TEST_ACCOUNT);
    await finishReload();
    expect(getCurrentPath()).toBe("/records");
    expect(window.location.search).toBe("?sid=2330");
  });

  test("[UPDATE-R2.8] refreshes the access token before it reloads", async () => {
    startApp("/");
    stubLoginState(backend, null);
    document.cookie = "csrftoken=test-csrf-token; path=/";
    const answer = holdAnswer(backend, "post", "account/refresh-token");
    await waitFor(() =>
      expect(backend.requestsTo("post", "account/refresh-token")).toHaveLength(1),
    );

    serviceWorker.finishDownload();
    await settle();
    expect(pageExits).toEqual([]);

    stubLoginState(backend, TEST_ACCOUNT);
    await answer({});
    await waitFor(() => expect(pageExits).toEqual([urlOf("/")]));
    await finishReload();
    expect(getCurrentPath()).toBe("/");
    expect(await screen.findByText("投入金額")).toBeInTheDocument();
  });

  test("[UPDATE-R2.9] returns from the edit page after a reload", async () => {
    await openApp("/", { viewport: PHONE_PORTRAIT });
    serviceWorker.finishDownload();

    await openFromSpeedDial(user, "新增交易紀錄");
    act(() => endRipples());
    await waitFor(() => expect(pageExits).toEqual([urlOf("/records/trade/new")]));
    await finishReload();
    await fillTradeRecord();
    await user.click(screen.getByRole("button", { name: "新增買進紀錄" }));
    await user.click(await screen.findByRole("button", { name: "完成" }));

    await waitFor(() => expect(getCurrentPath()).toBe("/"));
    expect(pageExits).toHaveLength(1);
  });

  test("[UPDATE-R2.10] reloads before the page is drawn even when the browser reports no network", async () => {
    const network = mockNetworkStatus();
    network.setOnline(false);
    startApp("/");
    backend.on("get", "account/me", "network-error");
    expect(await screen.findByText("沒有網路連線")).toBeInTheDocument();

    serviceWorker.finishDownload();
    await waitFor(() => expect(pageExits).toEqual([urlOf("/")]));
    await reloadApp();
    expect(await screen.findByText("沒有網路連線")).toBeInTheDocument();
    stubLoginState(backend, TEST_ACCOUNT);
    await user.click(screen.getByRole("button", { name: "重試" }));

    expect(await screen.findByText("投入金額")).toBeInTheDocument();
    network.setOnline(true);
  });

  test("[UPDATE-R2.11] opens the dashboard from the 404 page, and goes back to it", async () => {
    startApp("/records/abc");
    expect(await screen.findByText("找不到頁面")).toBeInTheDocument();
    serviceWorker.finishDownload();
    await settle();
    expect(pageExits).toEqual([]);

    await user.click(screen.getByRole("link", { name: "返回首頁" }));

    await waitFor(() => expect(pageExits).toEqual([urlOf("/")]));
    expect(backend.requestsTo("get", "account/me")).toEqual([]);
    await finishReload();
    expect(await screen.findByText("投入金額")).toBeInTheDocument();
    await pressBack();
    expect(getCurrentPath()).toBe("/records/abc");
    expect(await screen.findByText("找不到頁面")).toBeInTheDocument();
  });

  test("[UPDATE-R2.12] reloads on the login page after a logout", async () => {
    startApp("/settings");
    answerLogout(backend);
    answerAuthorizationUrl(backend);
    await screen.findByRole("button", { name: "登出" });
    serviceWorker.finishDownload();

    await logOut(router);

    // Again after the dialog has gone back in the history, which makes the browser
    // give up the first reload.
    await waitFor(() => expect(pageExits.at(-1)).toBe(urlOf("/login")));
    expect(new Set(pageExits)).toEqual(new Set([urlOf("/login")]));
    expect(pageExits.length).toBeGreaterThan(1);
    pageExits.length = 0;
    await reloadApp();
    await user.click(await screen.findByRole("button", { name: /Google/u }));
    await waitFor(() => expect(pageExits).toEqual([AUTHORIZATION_URL]));
  });

  test("[UPDATE-R2.13] does not refresh the access token while it reloads", async () => {
    startApp("/settings");
    await screen.findByText(TEST_ACCOUNT.username);
    await waitFor(() =>
      expect(backend.requestsTo("post", "account/open-session")).toHaveLength(1),
    );
    serviceWorker.finishDownload();
    stubLoginState(backend, null);
    const requestCount = backend.requests.length;

    await goTo("/");
    await settle();

    expect(pageExits).toEqual([urlOf("/")]);
    expect(backend.requests).toHaveLength(requestCount);
  });
});

describe("a backend that rejects the frontend", () => {
  test("sends the API version with every request", async () => {
    startApp("/settings");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    stubLoginState(backend, null);
    backend.on("get", "account/csrf-token", () => {
      document.cookie = "csrftoken=test-csrf-token; path=/";
      return {};
    });
    backend.on("post", "account/refresh-token", () => {
      if (!document.cookie.includes("csrftoken")) {
        return { status: 403, body: { code: "CSRF_TOKEN_RECOVERABLE" } };
      }
      stubLoginState(backend, TEST_ACCOUNT);
      return {};
    });
    await screen.findByText(TEST_ACCOUNT.username);
    await settle();

    const accepts = fetchSpy.mock.calls.map(([, init]) =>
      new Headers(init?.headers).get("Accept"),
    );
    expect(backend.requestsTo("get", "account/csrf-token")).toHaveLength(1);
    expect(backend.requestsTo("post", "account/refresh-token")).toHaveLength(2);
    expect(new Set(accepts)).toEqual(new Set(["application/json; version=1"]));
  });

  test("[UPDATE-R4.1] keeps the edit page when a save is rejected", async () => {
    await openApp("/records/trade/new", { viewport: PHONE_PORTRAIT });
    await fillTradeRecord();
    backend.setRejecting(true);

    await user.click(screen.getByRole("button", { name: "新增買進紀錄" }));

    await waitFor(() => expect(getToasts()).toEqual([["alert", TOO_OLD_MESSAGE]]));
    await settle();
    expect(getCurrentPath()).toBe("/records/trade/new");
    expect(field("成交股數")).toHaveValue("1,000");
    expect(field("成交單價")).toHaveValue("600");
    expect(pageExits).toEqual([]);
  });

  test("[UPDATE-R4.2] reloads from the network when a scheduled quote request is rejected", async () => {
    useFakeClock();
    await openApp("/", { account: STANDARD_ACCOUNT });
    backend.setRejecting(true);

    await waitForMarketRefresh();

    expect(serviceWorker.registration.unregister).toHaveBeenCalledTimes(1);
    expect(pageExits).toEqual([urlOf("/")]);
    expect(getToasts()).toEqual([]);
  });

  test("[UPDATE-R4.3, UPDATE-R4.5] opens the deployed version when the page opens with one that is too old", async () => {
    startApp("/records?sid=2330");
    backend.setRejecting(true);

    await waitFor(() => expect(pageExits).toEqual([urlOf("/records?sid=2330")]));
    expect(serviceWorker.registration.unregister).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[class*="loading_spinner"]')).toBeInTheDocument();
    expect(screen.queryByText("無法連上 Taigu")).not.toBeInTheDocument();

    backend.setRejecting(false);
    await finishReload();
    expect(getCurrentPath()).toBe("/records");
    expect(pageExits).toHaveLength(1);
  });

  test("[UPDATE-R4.4] waits for the editor window to close", async () => {
    useFakeClock();
    await openApp("/", { account: STANDARD_ACCOUNT });
    const dialog = await openSidebarMenuItem(user, "新增交易紀錄");
    await user.type(field("成交股數"), "1000");
    backend.setRejecting(true);

    await waitForMarketRefresh();
    expect(pageExits).toEqual([]);
    expect(field("成交股數")).toHaveValue("1,000");

    await user.click(within(dialog).getByRole("button", { name: "關閉" }));
    await user.click(await screen.findByRole("button", { name: "捨棄變更" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(pageExits).toEqual([]);
    await waitForMarketRefresh();
    expect(pageExits).toEqual([urlOf("/")]);
  });

  test("[UPDATE-R4.6] tells a visitor, and reloads when they change pages", async () => {
    serviceWorker = stubServiceWorker({ isControlled: false });
    mockViewport(DESKTOP);
    backend = stubFetch();
    stubLoginState(backend, null);
    answerAuthorizationUrl(backend);
    backend.on("get", "/service-worker.js", {});
    router = renderApp("/login");
    const loginButton = await screen.findByRole("button", { name: /Google/u });
    await settle();
    backend.setRejecting(true);

    await user.click(loginButton);
    expect(await screen.findByText(TOO_OLD_MESSAGE)).toBeInTheDocument();
    await settle();
    expect(getCurrentPath()).toBe("/login");
    expect(pageExits).toEqual([]);

    await goTo("/welcome");
    await waitFor(() => expect(pageExits).toEqual([urlOf("/welcome")]));
    backend.setRejecting(false);
    ({ router } = await reloadApp());
    await goTo("/login");
    await user.click(await screen.findByRole("button", { name: /Google/u }));
    await waitFor(() => expect(pageExits.at(-1)).toBe(AUTHORIZATION_URL));
  });

  test("[UPDATE-R4.7] shows a rejected export on its row", async () => {
    // The page downloads a file by clicking a link that it makes.
    const clickMadeLink = vi.spyOn(HTMLAnchorElement.prototype, "click");
    startApp("/settings/data-controls");
    const row = await screen.findByRole("button", { name: "匯出所有現金股利紀錄" });
    await settle();
    backend.setRejecting(true);

    await user.click(row);
    act(() => endRipples());

    await waitFor(() => expect(row).toHaveAccessibleDescription(TOO_OLD_MESSAGE));
    await settle();
    expect(clickMadeLink).not.toHaveBeenCalled();
    expect(pageExits).toEqual([]);
  });

  test("[UPDATE-R4.8] stays on the page while Cloudflare Pages cannot be reached", async () => {
    startApp("/records");
    backend.setRejecting(true);
    backend.on("get", "/service-worker.js", "network-error");

    expect(await screen.findByText("無法連上 Taigu")).toBeInTheDocument();
    expect(pageExits).toEqual([]);
    expect(serviceWorker.registration.unregister).not.toHaveBeenCalled();

    backend.on("get", "/service-worker.js", {});
    await user.click(screen.getByRole("button", { name: "重試" }));
    await waitFor(() => expect(pageExits).toEqual([urlOf("/records")]));
  });

  test("[UPDATE-R4.9] reloads on its own only once while every version is too old", async () => {
    startApp("/records");
    backend.setRejecting(true);
    await waitFor(() => expect(pageExits).toHaveLength(1));

    await reloadApp();
    expect(await screen.findByText("無法連上 Taigu")).toBeInTheDocument();
    await settle();
    expect(pageExits).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "重試" }));
    await waitFor(() => expect(pageExits).toHaveLength(2));
    backend.setRejecting(false);
    await finishReload();
    expect(getCurrentPath()).toBe("/records");
    expect(screen.queryByText("無法連上 Taigu")).not.toBeInTheDocument();
  });

  test("[UPDATE-R4.10] keeps the edit page while the user fills it in", async () => {
    useFakeClock();
    await openApp("/records/trade/new", {
      viewport: PHONE_PORTRAIT,
      account: STANDARD_ACCOUNT,
    });
    await user.type(field("成交股數"), "1000");
    backend.setRejecting(true);

    await waitForMarketRefresh();

    expect(pageExits).toEqual([]);
    expect(getCurrentPath()).toBe("/records/trade/new");
    expect(field("成交股數")).toHaveValue("1,000");
  });

  test("[UPDATE-R4.11] opens the edit page in the deployed version", async () => {
    startApp("/records/trade/new", { viewport: PHONE_PORTRAIT });
    backend.setRejecting(true);

    await waitFor(() => expect(pageExits).toEqual([urlOf("/records/trade/new")]));
  });

  test("[UPDATE-R4.12] waits for the next page change after a rejected action", async () => {
    useFakeClock();
    await openApp("/market/2330", {
      viewport: PHONE_PORTRAIT,
      account: STANDARD_ACCOUNT,
    });
    const heart = await screen.findByRole("button", { name: "加入關注" });
    backend.setRejecting(true);

    await user.click(heart);
    await waitFor(() => expect(getToasts()).toEqual([["alert", TOO_OLD_MESSAGE]]));
    await waitForMarketRefresh();
    expect(pageExits).toEqual([]);

    await goTo("/records/trade/new");
    await waitFor(() => expect(pageExits).toEqual([urlOf("/records/trade/new")]));
  });
});
