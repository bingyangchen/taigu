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
  sendRequest.mockReset().mockImplementation(async (endpoint: string) => {
    if (endpoint.startsWith("market/current-stock-info")) {
      return { "2330": { sid: "2330", name: "台積電", close: 600, fluct_price: 6 } };
    }
    return { data: [] };
  });
});

afterEach(() => {
  cleanup();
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
  sendRequest.mockImplementation(async (endpoint: string) => {
    if (endpoint.startsWith("market/current-stock-info")) {
      return {
        "2330": { sid: "2330", name: "台積電", close: 600, fluct_price: 6 },
        "2317": { sid: "2317", name: "鴻海", close: 200, fluct_price: -2 },
        "1301": { sid: "1301", name: "台塑", close: 40, fluct_price: 0.5 },
      };
    }
    return { data: [] };
  });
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
