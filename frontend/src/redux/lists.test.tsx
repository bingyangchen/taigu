import { expect, test } from "vitest";

import { renderAppWithRecords, waitForMainToLoad } from "../testing/accountRecords";
import type { StubbedResponse } from "../testing/fetch";
import { DESKTOP } from "../testing/viewport";
import {
  createRecord as createCashDividendRecord,
  fetchAllCashDividendRecords,
} from "./slices/CashDividendRecordSlice";
import { createDiscount, fetchAllDiscounts } from "./slices/HandlingFeeDiscountSlice";
import { addToFavorites, fetchAllFavorites } from "./slices/MemoSlice";
import { createPlan, fetchAllTradePlans } from "./slices/TradePlanSlice";
import { store } from "./store";

const CASH_DIVIDEND = { sid: "2330", deal_time: "2026-07-15", cash_dividend: 3000 };
const TRADE_PLAN = {
  sid: "2330",
  plan_type: "buy" as const,
  target_price: 500,
  target_quantity: 1000,
};
const DISCOUNT = { date: "2026-07-15", amount: 100, memo: "" };

test.each([
  {
    path: "cash-dividends",
    read: () => store.dispatch(fetchAllCashDividendRecords()).unwrap(),
    save: () => store.dispatch(createCashDividendRecord(CASH_DIVIDEND)).unwrap(),
    savedItem: { ...CASH_DIVIDEND, id: 1, company_name: "台積電" },
    getList: () => store.getState().cashDividend.cashDividendRecords,
  },
  {
    path: "trade-plans",
    read: () => store.dispatch(fetchAllTradePlans()).unwrap(),
    save: () => store.dispatch(createPlan(TRADE_PLAN)).unwrap(),
    savedItem: { ...TRADE_PLAN, id: "1", company_name: "台積電" },
    getList: () => store.getState().tradePlan.tradePlans,
  },
  {
    path: "handling-fee/discount",
    read: () => store.dispatch(fetchAllDiscounts()).unwrap(),
    save: () => store.dispatch(createDiscount(DISCOUNT)).unwrap(),
    savedItem: { ...DISCOUNT, id: 1 },
    getList: () => store.getState().handlingFeeDiscount.handlingFeeDiscountRecords,
  },
  {
    path: "favorites",
    savePath: "favorites/2330",
    read: () => store.dispatch(fetchAllFavorites()).unwrap(),
    save: () => store.dispatch(addToFavorites("2330")).unwrap(),
    savedItem: "2330",
    saveAnswer: { sid: "2330" },
    getList: () => store.getState().memo.favorites,
  },
])(
  "keeps what was saved while $path was read from before the save",
  async ({ path, savePath, read, save, savedItem, saveAnswer, getList }) => {
    const { backend } = renderAppWithRecords("/records", { viewport: DESKTOP });
    await waitForMainToLoad();
    let answerFirstRead: (response: StubbedResponse) => void = () => {};
    const firstAnswer = new Promise<StubbedResponse>((resolve) => {
      answerFirstRead = resolve;
    });
    const answers = [firstAnswer, { body: { data: [savedItem] } }];
    backend.on("get", path, () => answers.shift());
    backend.on("post", savePath ?? path, { body: saveAnswer ?? savedItem });

    const reading = read();
    await save();
    answerFirstRead({ body: { data: [] } });
    await reading;

    expect(getList()).toEqual([savedItem]);
    expect(answers).toHaveLength(0);
  },
);
