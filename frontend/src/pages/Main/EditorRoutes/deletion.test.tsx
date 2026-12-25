import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { beforeEach, expect, test, vi } from "vitest";

import { fetchAllCashDividendRecords } from "../../../redux/slices/CashDividendRecordSlice";
import { fetchAllDiscounts } from "../../../redux/slices/HandlingFeeDiscountSlice";
import { fetchAllTradePlans } from "../../../redux/slices/TradePlanSlice";
import { fetchAllTradeRecords } from "../../../redux/slices/TradeRecordSlice";
import { store } from "../../../redux/store";
import { renderInApp } from "../../../testing/appEnvironment";
import { getByCombinedText } from "../../../testing/combinedText";
import { stubFetch } from "../../../testing/fetch";
import { BUY_2330, DIVIDEND_2330, field } from "../../../testing/recordPages";
import { getCurrentPath, pressBack } from "../../../testing/router";
import { mockViewport, PHONE_PORTRAIT } from "../../../testing/viewport";
import type { HandlingFeeDiscount, TradePlan } from "../../../types";
import {
  CashDividendRecordEditRoute,
  HandlingFeeDiscountEditRoute,
  TradePlanEditRoute,
  TradeRecordEditRoute,
} from "./EditorRoutes";

const user = userEvent.setup({ delay: null });

const PLAN_2330: TradePlan = {
  id: "7",
  sid: "2330",
  company_name: "台積電",
  plan_type: "buy",
  target_price: 500,
  target_quantity: 1000,
};
const DISCOUNT: HandlingFeeDiscount = {
  id: 7,
  date: "2026-09-15",
  amount: 200,
  memo: "9 月退佣",
};

beforeEach(() => {
  mockViewport(PHONE_PORTRAIT);
  act(() => {
    // The store takes a result only for a request it saw start.
    store.dispatch(fetchAllTradeRecords.pending("trades", "1"));
    store.dispatch(fetchAllTradeRecords.fulfilled([BUY_2330], "trades", "1"));
    store.dispatch(fetchAllCashDividendRecords.pending("dividends"));
    store.dispatch(fetchAllCashDividendRecords.fulfilled([DIVIDEND_2330], "dividends"));
    store.dispatch(fetchAllTradePlans.pending("plans"));
    store.dispatch(fetchAllTradePlans.fulfilled([PLAN_2330], "plans"));
    store.dispatch(fetchAllDiscounts.pending("discounts"));
    store.dispatch(fetchAllDiscounts.fulfilled([DISCOUNT], "discounts"));
  });
});

/**
 * Deletes the item on its edit page, and stops where the page has asked the browser to
 * go back but the browser has not done so yet. Returns the confirmation's delete button.
 */
async function deleteUntilPageGoesBack({
  route,
  element,
  endpoint,
  label,
}: {
  route: { path: string; url: string };
  element: ReactElement;
  endpoint: string;
  label: string;
}): Promise<HTMLElement> {
  const backend = stubFetch();
  backend.on("get", "market/current-stock-info", { body: {} });
  backend.on("delete", endpoint, { body: {} });
  const router = renderInApp([
    { path: "/", element: <p>列表</p> },
    { path: route.path, element },
  ]);
  await act(() => router.navigate(route.url));
  const go = vi.spyOn(window.history, "go").mockImplementation(() => {});

  await user.click(screen.getByRole("button", { name: label }));
  const dialog = await screen.findByRole("dialog", { name: `${label}？` });
  const deleteButton = within(dialog).getByRole("button", { name: label });
  await user.click(deleteButton);
  await waitFor(() => expect(go).toHaveBeenCalledWith(-1));
  go.mockRestore();
  return deleteButton;
}

const DELETIONS = [
  {
    route: { path: "/records/trade/:recordId/edit", url: "/records/trade/1/edit" },
    element: <TradeRecordEditRoute />,
    endpoint: "trade-records/1",
    label: "刪除交易紀錄",
  },
  {
    route: {
      path: "/records/cash-dividend/:recordId/edit",
      url: "/records/cash-dividend/4/edit",
    },
    element: <CashDividendRecordEditRoute />,
    endpoint: "cash-dividends/4",
    label: "刪除現金股利",
  },
  {
    route: { path: "/plans/:planId/edit", url: "/plans/7/edit" },
    element: <TradePlanEditRoute />,
    endpoint: "trade-plans/7",
    label: "刪除買賣計畫",
  },
  {
    route: {
      path: "/handling-fee/discounts/:discountId/edit",
      url: "/handling-fee/discounts/7/edit",
    },
    element: <HandlingFeeDiscountEditRoute />,
    endpoint: "handling-fee/discount/7",
    label: "刪除折讓紀錄",
  },
];

test.each(DELETIONS)(
  "$label keeps the page as it is until the browser goes back",
  async (deletion) => {
    const deleteButton = await deleteUntilPageGoesBack(deletion);

    expect(screen.queryByText(/找不到這筆資料/)).not.toBeInTheDocument();
    expect(deleteButton).toBeInTheDocument();
    expect(deleteButton).toHaveAttribute("aria-disabled", "true");

    await pressBack();
    expect(getCurrentPath()).toBe("/");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  },
);

test("the net handling fee after the edit stays right once the discount is deleted", async () => {
  await deleteUntilPageGoesBack(DELETIONS[3]);
  // The fee of the only trade is 855, and the form still holds the discount of 200.
  expect(getByCombinedText("累積費用與稅855→變成655元")).toBeInTheDocument();
});

// Another device can delete the record while its page is open, and the backend answers
// 404 to saving it then.
test("shows that the record is missing once a new read no longer has it", () => {
  stubFetch().on("get", "market/current-stock-info", { body: {} });
  renderInApp([{ path: DELETIONS[0].route.path, element: DELETIONS[0].element }], {
    initialPath: DELETIONS[0].route.url,
  });
  expect(field("成交單價")).toBeInTheDocument();

  act(() => {
    store.dispatch(fetchAllTradeRecords.pending("later", "1"));
    store.dispatch(fetchAllTradeRecords.fulfilled([], "later", "1"));
  });

  expect(screen.getByText(/找不到這筆資料/)).toBeInTheDocument();
  expect(screen.getAllByRole("button")).toEqual([
    screen.getByRole("button", { name: "返回" }),
  ]);
});
