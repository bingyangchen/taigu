import { act, screen, waitFor } from "@testing-library/react";
import { expect, onTestFinished, test, vi } from "vitest";

import LocalDatabase from "../../storage/localDatabase";
import { TEST_ACCOUNT } from "../../testing/account";
import {
  makeQuote,
  renderAppWithRecords,
  waitForMainToLoad,
} from "../../testing/accountRecords";
import { holdAnswer, type StubbedResponse } from "../../testing/fetch";
import { readDayGroups } from "../../testing/recordPages";
import { DESKTOP } from "../../testing/viewport";
import type { TradeRecord } from "../../types";
import { store } from "../store";
import { fetchSingleStockInfo } from "./StockInfoSlice";
import {
  createRecord,
  deleteRecord,
  fetchAllTradeRecords,
  selectAccountLedger,
  updateRecord,
} from "./TradeRecordSlice";

const BUY_2330: TradeRecord = {
  id: 1,
  sid: "2330",
  company_name: "台積電",
  deal_time: "2026-03-02",
  deal_quantity: 1000,
  deal_price: 600,
  handling_fee: 855,
};

const makeRequestBody = (sid: string) => ({
  sid,
  deal_time: "2026-03-05",
  deal_price: 30,
  deal_quantity: 1000,
  handling_fee: 20,
});

/**
 * Makes this device's IndexedDB fail until the test ends. Dexie keeps the `transaction`
 * of a database it has opened, so what fails is taking an object store.
 */
function breakIndexedDb({ canRead }: { canRead: boolean }): void {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const getObjectStore = IDBTransaction.prototype.objectStore;
  const objectStore = vi
    .spyOn(IDBTransaction.prototype, "objectStore")
    .mockImplementation(function (this: IDBTransaction, name) {
      // Creating the database still works, or the next test would get one without tables.
      const isAllowed =
        this.mode === "versionchange" || (canRead && this.mode === "readonly");
      if (isAllowed) return getObjectStore.call(this, name);
      throw new DOMException("The storage is broken.", "UnknownError");
    });
  onTestFinished(() => objectStore.mockRestore());
}

const getShownDates = (): string[] =>
  readDayGroups().map(({ header }) => header.slice(0, 10));

test("[REC-R29.5] shows the records when this device can neither read nor store them", async () => {
  const { backend } = renderAppWithRecords("/records", {
    viewport: DESKTOP,
    tradeRecords: [BUY_2330],
    cashDividendRecords: [
      {
        id: 2,
        sid: "2330",
        company_name: "台積電",
        deal_time: "2026-07-15",
        cash_dividend: 3000,
      },
    ],
  });
  breakIndexedDb({ canRead: false });
  await waitForMainToLoad();

  expect(getShownDates()).toEqual(["2026-07-15", "2026-03-02"]);
  expect(screen.queryByRole("button", { name: "重試" })).not.toBeInTheDocument();
  expect(backend.requestsTo("get", "trade-records")).toHaveLength(1);
});

test("[REC-R29.6] shows every record when this device holds some but cannot store the new one", async () => {
  const heldRecord: TradeRecord = { ...BUY_2330, deal_time: "2024-03-01" };
  await LocalDatabase.prepareForAccount(TEST_ACCOUNT.id);
  await LocalDatabase.applyTradeRecordSyncResponse({
    last_revision: 1,
    updates: [heldRecord],
    deletes: [],
    is_full_snapshot: true,
  });
  const { backend } = renderAppWithRecords("/records", {
    viewport: DESKTOP,
    tradeRecords: [heldRecord, { ...BUY_2330, id: 2, deal_time: "2024-05-02" }],
  });
  breakIndexedDb({ canRead: true });
  await waitForMainToLoad();

  expect(getShownDates()).toEqual(["2024-05-02", "2024-03-01"]);
  expect(screen.queryByRole("button", { name: "重試" })).not.toBeInTheDocument();
  expect(
    backend
      .requestsTo("get", "trade-records")
      .map(({ query }) => query.get("since_revision")),
  ).toEqual(["1"]);
});

test("[REC-R29.7] keeps the records on screen when reading them again fails", async () => {
  const { router, backend, records } = renderAppWithRecords("/records", {
    viewport: DESKTOP,
    tradeRecords: [BUY_2330],
  });
  await waitForMainToLoad();
  records.setTradeRecordsReadable(false);

  await act(() => router.navigate("/settings"));
  await act(() => router.navigate("/records"));
  await waitFor(() => expect(store.getState().tradeRecord.didLoadFail).toBe(true));

  expect(backend.requestsTo("get", "trade-records")).toHaveLength(2);
  expect(getShownDates()).toEqual(["2026-03-02"]);
  expect(screen.queryByRole("button", { name: "重試" })).not.toBeInTheDocument();
  expect(store.getState().toast.toasts).toEqual([]);
});

test("keeps the changes the backend accepted when this device cannot store them", async () => {
  const { records } = renderAppWithRecords("/records", {
    viewport: DESKTOP,
    tradeRecords: [BUY_2330],
  });
  await waitForMainToLoad();
  breakIndexedDb({ canRead: false });

  await store.dispatch(createRecord(makeRequestBody("2002"))).unwrap();
  await store.dispatch(updateRecord({ id: "1", ...makeRequestBody("2317") })).unwrap();
  expect(store.getState().tradeRecord.tradeRecords).toEqual(
    expect.arrayContaining(records.tradeRecords),
  );
  expect(store.getState().tradeRecord.tradeRecords).toHaveLength(2);

  await store.dispatch(deleteRecord(1)).unwrap();
  expect(store.getState().tradeRecord.tradeRecords).toEqual(records.tradeRecords);
});

test("keeps both records when two saves overlap", async () => {
  const { backend, records } = renderAppWithRecords("/records", { viewport: DESKTOP });
  await waitForMainToLoad();
  const releases: ((response: StubbedResponse) => void)[] = [];
  backend.on(
    "post",
    "trade-records",
    () => new Promise((resolve) => releases.push(resolve)),
  );
  const saves = ["2002", "2317"].map((sid) =>
    store.dispatch(createRecord(makeRequestBody(sid))).unwrap(),
  );
  await waitFor(() => expect(releases).toHaveLength(2));

  // The later save is answered first.
  for (const [index, sid] of [...["2002", "2317"].entries()].reverse()) {
    releases[index]({ body: records.createTradeRecord(makeRequestBody(sid)) });
  }
  await Promise.all(saves);

  expect(store.getState().tradeRecord.tradeRecords.map(({ sid }) => sid)).toEqual([
    "2002",
    "2317",
  ]);
});

test.each([
  ["creates", () => store.dispatch(createRecord(makeRequestBody("2002"))).unwrap()],
  [
    "edits",
    () =>
      store.dispatch(updateRecord({ id: "1", ...makeRequestBody("2317") })).unwrap(),
  ],
  ["deletes", () => store.dispatch(deleteRecord(1)).unwrap()],
])(
  "keeps a save that %s a record while the records are read from before it",
  async (_name, save: () => Promise<unknown>) => {
    const { backend, records } = renderAppWithRecords("/records", {
      viewport: DESKTOP,
      tradeRecords: [BUY_2330],
    });
    await waitForMainToLoad();
    const makeAnswer = (updates: TradeRecord[]): StubbedResponse => ({
      body: { last_revision: 2, updates, deletes: [], is_full_snapshot: true },
    });
    let answerFirstRead: (response: StubbedResponse) => void = () => {};
    const firstAnswer = new Promise<StubbedResponse>((resolve) => {
      answerFirstRead = resolve;
    });
    const answers = [() => firstAnswer, () => makeAnswer(records.tradeRecords)];
    backend.on("get", "trade-records", () => answers.shift()?.());

    const read = store.dispatch(fetchAllTradeRecords(TEST_ACCOUNT.id)).unwrap();
    await save();
    const savedRecords = [...store.getState().tradeRecord.tradeRecords];
    expect(savedRecords).not.toEqual([BUY_2330]);
    answerFirstRead(makeAnswer([BUY_2330]));
    await read;

    expect(store.getState().tradeRecord.tradeRecords).toEqual(savedRecords);
    expect(answers).toHaveLength(0);
  },
);

test("lists a created record once when the records are read before the save is answered", async () => {
  const { backend, records } = renderAppWithRecords("/records", { viewport: DESKTOP });
  await waitForMainToLoad();
  const answerSave = holdAnswer(backend, "post", "trade-records");
  const save = store.dispatch(createRecord(makeRequestBody("2002"))).unwrap();
  const created = records.createTradeRecord(makeRequestBody("2002"));
  await store.dispatch(fetchAllTradeRecords(TEST_ACCOUNT.id)).unwrap();
  expect(store.getState().tradeRecord.tradeRecords).toEqual([created]);

  await answerSave({ body: created });
  await save;

  expect(store.getState().tradeRecord.tradeRecords).toEqual([created]);
});

test("orders the records newest first, and the last added first within a date", async () => {
  renderAppWithRecords("/records", {
    viewport: DESKTOP,
    tradeRecords: [BUY_2330, { ...BUY_2330, id: 2, deal_time: "2026-04-01" }],
  });
  await waitForMainToLoad();
  const getOrder = (): string[] =>
    store.getState().tradeRecord.tradeRecords.map(({ sid }) => sid);

  await store
    .dispatch(createRecord({ ...makeRequestBody("2002"), deal_time: "2026-03-02" }))
    .unwrap();
  expect(getOrder()).toEqual(["2330", "2002", "2330"]);

  await store
    .dispatch(
      updateRecord({ id: "1", ...makeRequestBody("2317"), deal_time: "2026-05-01" }),
    )
    .unwrap();
  expect(getOrder()).toEqual(["2317", "2330", "2002"]);
});

test("works the ledger out again only when the trade records change", async () => {
  renderAppWithRecords("/records", {
    viewport: DESKTOP,
    tradeRecords: [BUY_2330],
    quotes: { "2330": makeQuote("2330", 600) },
  });
  await waitForMainToLoad();
  const ledger = selectAccountLedger(store.getState());

  await store.dispatch(fetchSingleStockInfo("2330")).unwrap();
  expect(selectAccountLedger(store.getState())).toBe(ledger);

  await store.dispatch(createRecord(makeRequestBody("2002"))).unwrap();
  expect(selectAccountLedger(store.getState())).not.toBe(ledger);
});
