import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";

import CurrentPlan from "../../pages/Settings/CurrentPlan/CurrentPlan";
import { createRecord } from "../../redux/slices/TradeRecordSlice";
import { store } from "../../redux/store";
import { stubLoginState, TEST_ACCOUNT } from "../../testing/account";
import { renderInApp } from "../../testing/appEnvironment";
import { type FetchStub, stubFetch } from "../../testing/fetch";
import { getCurrentPath } from "../../testing/router";
import PlanUpsellModal from "./PlanUpsellModal";

const user = userEvent.setup();

const PLAN_PAGE_PATH = "/settings/current-plan";

/**
 * Sends a new trade record, as the editor does on 「新增買進紀錄」, while the backend
 * refuses it for the monthly quota, on a page that shows the upsell as Main does.
 */
async function addTradeRecordOverMonthlyQuota(): Promise<FetchStub> {
  const backend = stubFetch();
  stubLoginState(backend, TEST_ACCOUNT);
  backend.on("post", "trade-records", {
    status: 402,
    body: {
      code: "QUOTA_EXCEEDED",
      resource: "records",
      message: "Free 方案每月最多只能新增 20 筆交易紀錄與現金股利。",
    },
  });
  renderInApp(
    [
      { path: "/records", element: <PlanUpsellModal /> },
      { path: PLAN_PAGE_PATH, element: <CurrentPlan /> },
    ],
    { initialPath: "/records" },
  );
  await act(async () => {
    await store.dispatch(
      createRecord({
        sid: "2330",
        deal_time: "2026-10-21",
        deal_price: 100,
        deal_quantity: 1000,
        handling_fee: 142,
      }),
    );
  });
  return backend;
}

test("[BILL-R9.1, BILL-R9.3] shows the monthly quota upsell when a new trade record is refused", async () => {
  await addTradeRecordOverMonthlyQuota();

  const upsell = await screen.findByRole("dialog", { name: "這個月的新增額度已用完" });
  expect(within(upsell).getByText("目前限制").nextElementSibling).toHaveTextContent(
    "Free 方案每月最多只能新增 20 筆交易紀錄與現金股利。",
  );
  expect(within(upsell).getByRole("button", { name: "關閉" })).toBeInTheDocument();
  expect(
    within(upsell).getByRole("button", { name: "查看 Standard 方案" }),
  ).toBeInTheDocument();
});

test("[BILL-R9.2] closes the upsell and opens the plan page", async () => {
  const backend = await addTradeRecordOverMonthlyQuota();
  // What the plan page shows is CurrentPlan.test.tsx's concern; here it only loads.
  backend.on("get", "billing/subscription", { status: 500 });
  const upsell = await screen.findByRole("dialog", { name: "這個月的新增額度已用完" });

  await user.click(within(upsell).getByRole("button", { name: "查看 Standard 方案" }));

  await waitFor(() => expect(getCurrentPath()).toBe(PLAN_PAGE_PATH));
  expect(upsell).not.toBeInTheDocument();
  expect(backend.requestsTo("get", "billing/subscription")).toHaveLength(1);
});
