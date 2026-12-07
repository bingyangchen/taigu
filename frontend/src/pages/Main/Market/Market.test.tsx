import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, expect, type Mock, test, vi } from "vitest";

import { changeMarketPageSubpage } from "../../../redux/slices/MainPageSlice";
import { fakeAddToFavorites } from "../../../redux/slices/MemoSlice";
import { fetchAllTradeRecords } from "../../../redux/slices/TradeRecordSlice";
import { store } from "../../../redux/store";
import { mockNetworkStatus } from "../../../testing/network";
import { DESKTOP, mockViewport, PHONE_PORTRAIT } from "../../../testing/viewport";
import Api from "../../../utils/api";
import { ACCOUNT_DATA_CLEARED } from "../../../utils/session";
import Market from "./Market";

vi.mock("../../../utils/api", () => ({ default: { sendRequest: vi.fn() } }));
vi.mock("../../../storage/localDatabase");

const sendRequest = Api.sendRequest as Mock;

interface StockQuote {
  sid: string;
  name: string;
  close: number;
  fluct_price: number;
}

// What the price endpoint answers; `null` makes it fail as if the backend were down.
let sidToQuote: Record<string, StockQuote> | null;

function makeQuote(
  sid: string,
  name: string,
  close: number,
  fluctPrice = 0,
): StockQuote {
  return { sid, name, close, fluct_price: fluctPrice };
}

beforeAll(() => {
  const observer = class {
    public observe(): void {}
    public unobserve(): void {}
    public disconnect(): void {}
  };
  Object.assign(window, { IntersectionObserver: observer, ResizeObserver: observer });
});

beforeEach(() => {
  mockNetworkStatus().setOnline(true);
  store.dispatch({ type: ACCOUNT_DATA_CLEARED });
  store.dispatch(changeMarketPageSubpage("holding"));
  sidToQuote = { "2330": makeQuote("2330", "台積電", 600, 6) };
  sendRequest.mockReset().mockImplementation(async (endpoint: string) => {
    if (endpoint.startsWith("market/current-stock-info")) {
      if (sidToQuote === null) throw new TypeError("Failed to fetch");
      return sidToQuote;
    }
    return { data: [] };
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// The worker that turns trade records into holdings is not part of these tests, so
// the holdings it would compute go straight into the store.
async function showHoldings(heldShares: number): Promise<void> {
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={["/market"]}>
        <Market />
      </MemoryRouter>
    </Provider>,
  );
  await act(async () => {
    store.dispatch(fetchAllTradeRecords.pending("request", "1"));
    store.dispatch(
      fetchAllTradeRecords.fulfilled(
        {
          tradeRecords: [],
          sidTradeRecordsMap: { "2330": [] },
          sidHandlingFeeMap: {},
          sidGainMap: {},
          sidYearlyGainMap: {},
          sidCashInvestedMap: { "2330": heldShares * 500 },
          stockWarehouse: { "2330": Array<number>(heldShares).fill(500) },
          totalCashInvested: heldShares * 500,
          grossHandlingFee: 0,
          cashInvestedChartData: [],
          tradeVolumeChartData: [],
          averageCashInvested: 0,
        },
        "request",
        "1",
      ),
    );
  });
}

test("[HOLD-R10.1] shows exactly one lot as 1 張", async () => {
  mockViewport(PHONE_PORTRAIT);
  await showHoldings(1000);
  expect(screen.getByText("庫存 1 張")).toBeInTheDocument();
});

test("[HOLD-R10.2] shows a holding that is not whole lots in 張 with decimals", async () => {
  mockViewport(DESKTOP);
  await showHoldings(1234);
  expect(screen.getByText("庫存").nextElementSibling).toHaveTextContent("1.234 張");
});

test("keeps a holding under one lot in 股", async () => {
  mockViewport(PHONE_PORTRAIT);
  await showHoldings(999);
  expect(screen.getByText("庫存 999 股")).toBeInTheDocument();
});

test("[FAV-R4.1] switches the list to the favorites", async () => {
  mockViewport(PHONE_PORTRAIT);
  sidToQuote = {
    "2330": makeQuote("2330", "台積電", 600, 6),
    "2317": makeQuote("2317", "鴻海", 200, -2),
    "1301": makeQuote("1301", "台塑", 40, 0.5),
  };
  for (const sid of ["2330", "2317", "1301"]) store.dispatch(fakeAddToFavorites(sid));
  await showHoldings(1000);

  await userEvent.click(screen.getByRole("tab", { name: "關注" }));

  expect(screen.getByRole("tab", { name: "關注" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  for (const name of ["台積電", "鴻海", "台塑"]) {
    expect(await screen.findByText(name)).toBeInTheDocument();
  }
});

const retryButtonName = "重新整理關注的股票價格";

// Leaves the 關注 tab showing 2330 at 1,000 after a failed price fetch, as FAV-R12.1
// sets up.
async function failFavoritePriceFetch(): Promise<void> {
  mockViewport(PHONE_PORTRAIT);
  sidToQuote = { "2330": makeQuote("2330", "台積電", 1000) };
  store.dispatch(fakeAddToFavorites("2330"));
  await showHoldings(1000);
  await userEvent.click(screen.getByRole("tab", { name: "關注" }));
  expect(await screen.findByText("1,000")).toBeInTheDocument();

  sidToQuote = null;
  await userEvent.click(screen.getByRole("tab", { name: "持股" }));
  await userEvent.click(screen.getByRole("tab", { name: "關注" }));
  await screen.findByRole("button", { name: retryButtonName });
}

test("[FAV-R12.1] keeps the last prices and shows the retry button", async () => {
  await failFavoritePriceFetch();
  expect(screen.getByText("1,000")).toBeInTheDocument();
});

test("[FAV-R12.2] refetches when the retry button is pressed", async () => {
  await failFavoritePriceFetch();
  sidToQuote = { "2330": makeQuote("2330", "台積電", 1010, 10) };

  await userEvent.click(screen.getByRole("button", { name: retryButtonName }));

  expect(await screen.findByText("1,010")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: retryButtonName }),
  ).not.toBeInTheDocument();
});

test("[FAV-R12.3] hides the retry button after a scheduled refresh succeeds", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  await failFavoritePriceFetch();
  sidToQuote = { "2330": makeQuote("2330", "台積電", 1010, 10) };

  const refreshIntervalSeconds =
    store.getState().account.subscription.market_refresh_interval_seconds;
  await act(() => vi.advanceTimersByTimeAsync(refreshIntervalSeconds * 1000));

  expect(await screen.findByText("1,010")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: retryButtonName }),
  ).not.toBeInTheDocument();
});
