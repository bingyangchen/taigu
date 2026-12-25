import { expect, test } from "vitest";

import { fetchAccountInfo, updateAccountInfo } from "../redux/slices/AccountSlice";
import {
  createRecord as createCashDividendRecord,
  fetchAllCashDividendRecords,
} from "../redux/slices/CashDividendRecordSlice";
import {
  createDiscount,
  fetchAllDiscounts,
} from "../redux/slices/HandlingFeeDiscountSlice";
import {
  addToFavorites,
  fakeAddToFavorites,
  fakeRemoveFromFavorites,
  fetchAllFavorites,
  fetchCompanyInfo,
  removeFromFavorites,
  updateOrCreateMemo,
} from "../redux/slices/MemoSlice";
import { createPlan, fetchAllTradePlans } from "../redux/slices/TradePlanSlice";
import { store } from "../redux/store";
import { TEST_ACCOUNT } from "../testing/account";
import { renderAppWithRecords, waitForMainToLoad } from "../testing/accountRecords";
import { holdAnswer, type StubbedResponse } from "../testing/fetch";
import { DESKTOP } from "../testing/viewport";

const CASH_DIVIDEND = { sid: "2330", deal_time: "2026-07-15", cash_dividend: 3000 };
const SAVED_CASH_DIVIDEND = { ...CASH_DIVIDEND, id: 1, company_name: "台積電" };
const TRADE_PLAN = {
  sid: "2330",
  plan_type: "buy" as const,
  target_price: 500,
  target_quantity: 1000,
};
const SAVED_TRADE_PLAN = { ...TRADE_PLAN, id: "1", company_name: "台積電" };
const DISCOUNT = { date: "2026-07-15", amount: 100, memo: "" };
const SAVED_DISCOUNT = { ...DISCOUNT, id: 1 };
const COMPANY_INFO = {
  sid: "2330",
  company_name: "台積電",
  business: "晶圓代工",
  note: "舊筆記",
  material_facts: [],
};
const RENAMED_ACCOUNT = { ...TEST_ACCOUNT, username: "示範帳號二" };

interface Case {
  name: string;
  readPath: string;
  read: () => Promise<unknown>;
  bodyBefore: unknown;
  bodyAfter: unknown;
  save: () => Promise<unknown>;
  saveRequest: [method: string, path: string];
  saveBody: unknown;
  getShown: () => unknown;
  shownAfter: unknown;
}

const CASES: Case[] = [
  {
    name: "a cash dividend",
    readPath: "cash-dividends",
    read: () => store.dispatch(fetchAllCashDividendRecords()).unwrap(),
    bodyBefore: { data: [] },
    bodyAfter: { data: [SAVED_CASH_DIVIDEND] },
    save: () => store.dispatch(createCashDividendRecord(CASH_DIVIDEND)).unwrap(),
    saveRequest: ["post", "cash-dividends"],
    saveBody: SAVED_CASH_DIVIDEND,
    getShown: () => store.getState().cashDividend.cashDividendRecords,
    shownAfter: [SAVED_CASH_DIVIDEND],
  },
  {
    name: "a trade plan",
    readPath: "trade-plans",
    read: () => store.dispatch(fetchAllTradePlans()).unwrap(),
    bodyBefore: { data: [] },
    bodyAfter: { data: [SAVED_TRADE_PLAN] },
    save: () => store.dispatch(createPlan(TRADE_PLAN)).unwrap(),
    saveRequest: ["post", "trade-plans"],
    saveBody: SAVED_TRADE_PLAN,
    getShown: () => store.getState().tradePlan.tradePlans,
    shownAfter: [SAVED_TRADE_PLAN],
  },
  {
    name: "a handling fee discount",
    readPath: "handling-fee/discount",
    read: () => store.dispatch(fetchAllDiscounts()).unwrap(),
    bodyBefore: { data: [] },
    bodyAfter: { data: [SAVED_DISCOUNT] },
    save: () => store.dispatch(createDiscount(DISCOUNT)).unwrap(),
    saveRequest: ["post", "handling-fee/discount"],
    saveBody: SAVED_DISCOUNT,
    getShown: () => store.getState().handlingFeeDiscount.handlingFeeDiscountRecords,
    shownAfter: [SAVED_DISCOUNT],
  },
  {
    name: "a stock added to the favorites",
    readPath: "favorites",
    read: () => store.dispatch(fetchAllFavorites()).unwrap(),
    bodyBefore: { data: [] },
    bodyAfter: { data: ["2330"] },
    save: () => {
      store.dispatch(fakeAddToFavorites("2330"));
      return store.dispatch(addToFavorites("2330")).unwrap();
    },
    saveRequest: ["post", "favorites/2330"],
    saveBody: { sid: "2330" },
    getShown: () => store.getState().memo.favorites,
    shownAfter: ["2330"],
  },
  {
    name: "a stock removed from the favorites",
    readPath: "favorites",
    read: () => store.dispatch(fetchAllFavorites()).unwrap(),
    bodyBefore: { data: ["2330"] },
    bodyAfter: { data: [] },
    save: () => {
      store.dispatch(fakeRemoveFromFavorites("2330"));
      return store.dispatch(removeFromFavorites("2330")).unwrap();
    },
    saveRequest: ["delete", "favorites/2330"],
    saveBody: { sid: "2330" },
    getShown: () => store.getState().memo.favorites,
    shownAfter: [],
  },
  {
    name: "a stock's note",
    readPath: "stock-memo/company-info",
    read: () => store.dispatch(fetchCompanyInfo("2330")).unwrap(),
    bodyBefore: { "2330": COMPANY_INFO },
    bodyAfter: { "2330": { ...COMPANY_INFO, note: "新筆記" } },
    save: () =>
      store.dispatch(updateOrCreateMemo({ sid: "2330", note: "新筆記" })).unwrap(),
    saveRequest: ["post", "stock-memo/2330"],
    saveBody: {
      sid: "2330",
      company_name: "台積電",
      business: "晶圓代工",
      note: "新筆記",
    },
    getShown: () => store.getState().memo.sidCompanyInfoMap["2330"].note,
    shownAfter: "新筆記",
  },
  {
    name: "the user's name",
    readPath: "account/me",
    read: () => store.dispatch(fetchAccountInfo()).unwrap(),
    bodyBefore: TEST_ACCOUNT,
    bodyAfter: RENAMED_ACCOUNT,
    save: () =>
      store
        .dispatch(updateAccountInfo({ username: "示範帳號二", avatar_url: "" }))
        .unwrap(),
    saveRequest: ["post", "account/update"],
    saveBody: RENAMED_ACCOUNT,
    getShown: () => store.getState().account.username,
    shownAfter: "示範帳號二",
  },
];

// The save is on its way before the read starts, as when the user taps the heart and
// then opens a page that reads the favorites again.
test.each(CASES)(
  "keeps $name saved while the data is read from before the save",
  async ({
    readPath,
    read,
    bodyBefore,
    bodyAfter,
    save,
    saveRequest,
    saveBody,
    getShown,
    shownAfter,
  }) => {
    const { backend } = renderAppWithRecords("/records", { viewport: DESKTOP });
    await waitForMainToLoad();
    let answerRead: (response: StubbedResponse) => void = () => {};
    const heldAnswer = new Promise<StubbedResponse>((resolve) => {
      answerRead = resolve;
    });
    const answers = [{ body: bodyBefore }, heldAnswer, { body: bodyAfter }];
    backend.on("get", readPath, () => answers.shift());
    await read();
    const answerSave = holdAnswer(backend, ...saveRequest);

    const saving = save();
    const reading = read();
    await answerSave({ body: saveBody });
    await saving;
    answerRead({ body: bodyBefore });
    await reading;

    expect(getShown()).toEqual(shownAfter);
    expect(answers).toHaveLength(0);
  },
);

test("reads the data once when only other data is saved meanwhile", async () => {
  const { backend } = renderAppWithRecords("/records", { viewport: DESKTOP });
  await waitForMainToLoad();
  const answerRead = holdAnswer(backend, "get", "favorites");
  const requestCount = backend.requestsTo("get", "favorites").length;

  const reading = store.dispatch(fetchAllFavorites()).unwrap();
  await store.dispatch(createCashDividendRecord(CASH_DIVIDEND)).unwrap();
  await answerRead({ body: { data: ["2330"] } });
  await reading;

  expect(store.getState().memo.favorites).toEqual(["2330"]);
  expect(backend.requestsTo("get", "favorites")).toHaveLength(requestCount + 1);
});
