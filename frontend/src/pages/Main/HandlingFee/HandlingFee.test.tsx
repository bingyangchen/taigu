import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider } from "react-redux";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, expect, type Mock, test, vi } from "vitest";

import { fetchAllDiscounts } from "../../../redux/slices/HandlingFeeDiscountSlice";
import {
  createRecord,
  fetchAllTradeRecords,
} from "../../../redux/slices/TradeRecordSlice";
import { store } from "../../../redux/store";
import { endRipples } from "../../../testing/animation";
import { DESKTOP, mockViewport } from "../../../testing/viewport";
import { computeTradeRecordState, stubWorker } from "../../../testing/worker";
import type { ComputedTradeRecordState, TradeRecord } from "../../../types";
import Api from "../../../utils/api";
import {
  acceptCurrentSession,
  ACCOUNT_DATA_CLEARED,
  SESSION_VERSION_KEY,
} from "../../../utils/session";
import Dashboard from "../Dashboard/Dashboard";
import HandlingFee from "./HandlingFee";

vi.mock("../../../utils/api", () => ({
  ApiError: class extends Error {},
  default: { sendRequest: vi.fn() },
}));
vi.mock("../../../storage/localDatabase");
vi.mock("../../../components", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../components")>()),
  Chart: () => null,
  MarketIndexSummary: () => null,
  MarketValuePieChart: () => null,
  SimpleCashInvestedLineChart: () => null,
}));

const sendRequest = Api.sendRequest as Mock;
const user = userEvent.setup();

// The worker's state for each number of trade records, which the stub answers with.
let workerStates: { [recordCount: number]: ComputedTradeRecordState } = {};

beforeAll(() => {
  const observer = class {
    public observe(): void {}
    public unobserve(): void {}
    public disconnect(): void {}
  };
  Object.assign(window, { IntersectionObserver: observer, ResizeObserver: observer });
  stubWorker((message) => workerStates[(message as TradeRecord[]).length]);
});

beforeEach(() => {
  mockViewport(DESKTOP);
  store.dispatch({ type: ACCOUNT_DATA_CLEARED });
  localStorage.setItem(SESSION_VERSION_KEY, "test-handling-fee");
  acceptCurrentSession();
  window.history.replaceState(null, "", "/");
  sendRequest.mockReset().mockResolvedValue({});
});

afterEach(() => {
  localStorage.removeItem(SESSION_VERSION_KEY);
  acceptCurrentSession();
});

function trade(id: number, handlingFee: number): TradeRecord {
  return {
    id,
    deal_time: "2026-08-03",
    sid: "2330",
    company_name: "台積電",
    deal_price: 100,
    deal_quantity: 1,
    handling_fee: handlingFee,
  };
}

const feeCard = (): HTMLElement => screen.getByRole("link", { name: /^費用與稅\(-\)/ });

test("[FEE-R1.1] the card and the page show the net handling fee", async () => {
  const trades = [trade(1, 20), trade(2, 30)];
  const newTrade = trade(3, 25);
  workerStates = {
    2: await computeTradeRecordState(trades),
    3: await computeTradeRecordState([newTrade, ...trades]),
  };
  act(() => {
    store.dispatch(fetchAllTradeRecords.pending("trades", "1"));
    store.dispatch(fetchAllTradeRecords.fulfilled(workerStates[2], "trades", "1"));
    store.dispatch(fetchAllDiscounts.pending("discounts"));
    store.dispatch(
      fetchAllDiscounts.fulfilled(
        [{ id: 1, date: "2026-08-03", amount: 15, memo: "" }],
        "discounts",
      ),
    );
  });

  window.history.replaceState(null, "", "/");
  const router = createBrowserRouter([
    { path: "/", element: <Dashboard /> },
    { path: "/handling-fee", element: <HandlingFee /> },
  ]);
  render(
    <Provider store={store}>
      <RouterProvider router={router} />
    </Provider>,
  );

  expect(feeCard()).toHaveTextContent(/\$35$/);

  await user.click(feeCard());
  endRipples();
  expect(router.state.location.pathname).toBe("/handling-fee");
  const total = screen.getByText("累積費用與稅").nextElementSibling;
  await waitFor(() => expect(total).toHaveTextContent(/^\$35$/));

  await act(() => router.navigate("/"));
  sendRequest.mockResolvedValue(newTrade);
  await act(() =>
    store.dispatch(
      createRecord({
        sid: "2330",
        deal_time: "2026-08-03",
        deal_price: 100,
        deal_quantity: 1,
        handling_fee: 25,
      }),
    ),
  );
  expect(feeCard()).toHaveTextContent(/\$60$/);
});
