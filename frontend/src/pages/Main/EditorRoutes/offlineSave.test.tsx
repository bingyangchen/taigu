import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { OfflineNotice, ToastList } from "../../../components";
import { store } from "../../../redux/store";
import LocalDatabase from "../../../storage/localDatabase";
import { getToasts } from "../../../testing/accountScreens";
import { renderInApp } from "../../../testing/appEnvironment";
import { type FetchStub, stubFetch } from "../../../testing/fetch";
import { mockNetworkStatus } from "../../../testing/network";
import { getCurrentPath } from "../../../testing/router";
import { mockViewport, PHONE_PORTRAIT } from "../../../testing/viewport";
import { TradeRecordCreateRoute } from "./EditorRoutes";

// No delay between actions, so fake timers do not stall user-event.
const user = userEvent.setup({ delay: null, advanceTimers: vi.advanceTimersByTime });
const CREATE_PATH = "/records/trade/new";
const TSMC = { sid: "2330", name: "台積電", quantity: 0, close: 600, fluct_price: 0 };

let backend: FetchStub;
let network: ReturnType<typeof mockNetworkStatus>;

beforeEach(() => {
  // Only the timers the page waits on are faked; IndexedDB keeps its own.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  mockViewport(PHONE_PORTRAIT);
  network = mockNetworkStatus();
  backend = stubFetch();
  backend.on("get", "market/search", {
    body: { data: [{ sid: "2330", name: "台積電" }] },
  });
  backend.on("get", "market/company-names", { body: { "2330": "台積電" } });
  backend.on("get", "market/current-stock-info", { body: { "2330": TSMC } });
  // The browser cannot reach the backend while it has no network.
  backend.on("post", "trade-records", "network-error");
});

afterEach(() => {
  network.setOnline(true);
  vi.useRealTimers();
});

function advance(milliseconds: number): void {
  act(() => {
    vi.advanceTimersByTime(milliseconds);
  });
}

const field = (name: string): HTMLElement => screen.getByRole("textbox", { name });

/** The editor page as the app shows it, with the offline notice and the toasts. */
function openEditor(): void {
  renderInApp(
    [
      {
        path: CREATE_PATH,
        element: (
          <>
            <TradeRecordCreateRoute />
            <OfflineNotice narrowPlacement="bottom" />
            <ToastList />
          </>
        ),
      },
    ],
    { initialPath: CREATE_PATH },
  );
}

test("[ACCT-R18.19] shows an error and keeps the editor when it sends without a network", async () => {
  openEditor();
  const stockInput = await screen.findByRole("combobox", { name: "股票" });
  await user.click(stockInput);
  await user.type(stockInput, "2330");
  advance(300);
  await user.click(await screen.findByRole("option", { name: /2330/ }));
  await user.type(field("成交股數"), "1");
  await user.type(field("成交單價"), "600");
  network.setOnline(false);
  advance(3000);
  const offlineNotice = screen.getByText("沒有網路連線");

  await user.click(screen.getByRole("button", { name: "新增買進紀錄" }));

  expect(await screen.findByRole("alert")).toBeInTheDocument();
  expect(getToasts()).toEqual([["alert", expect.any(String)]]);
  expect(offlineNotice).toBeInTheDocument();
  expect(getCurrentPath()).toBe(CREATE_PATH);
  const stockStep = screen.getByRole("region", { name: "股票" });
  expect(within(stockStep).getByRole("button", { expanded: false })).toHaveTextContent(
    "2330 台積電",
  );
  expect(field("成交股數")).toHaveValue("1");
  expect(field("成交單價")).toHaveValue("600");
  expect(backend.requestsTo("post", "trade-records")).toHaveLength(1);
  // The records page reads the trade records from the store and from IndexedDB.
  expect(store.getState().tradeRecord.tradeRecords).toEqual([]);
  expect(await LocalDatabase.getTradeRecords()).toEqual([]);
});
