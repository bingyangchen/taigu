import { Dexie } from "dexie";
import { expect, test, vi } from "vitest";

import { resetAppStateWhenTestEnds } from "../testing/appEnvironment";
import { BUY_2330 } from "../testing/recordPages";

const STORES = {
  tradeRecords: "id, [deal_time+id], sid",
  metadata: "key",
  marketIndexHistoricalPrices: "[market+date]",
  marketIndexHistoricalPricesLastRevisions: "market",
};

/** Opens the database as a frontend with another version of it does. */
async function openVersion(version: number, stores = STORES): Promise<Dexie> {
  const database = new Dexie("taigu");
  database.version(version).stores(stores);
  await database.open();
  return database;
}

async function loadLocalDatabase() {
  vi.resetModules();
  return (await import("./localDatabase")).default;
}

test("clears the data that an older version of the database holds", async () => {
  resetAppStateWhenTestEnds();
  await Dexie.delete("taigu");
  const older = await openVersion(3);
  await older.table("metadata").put({ key: "accountId", value: "1" });
  await older.table("metadata").put({ key: "tradeRecordsLastRevision", value: 5 });
  await older.table("tradeRecords").put(BUY_2330);
  await older
    .table("marketIndexHistoricalPrices")
    .put({ market: "tse", date: "2026-12-01", price: 1 });
  await older
    .table("marketIndexHistoricalPricesLastRevisions")
    .put({ market: "tse", lastRevision: 9 });
  older.close();

  const LocalDatabase = await loadLocalDatabase();

  expect(await LocalDatabase.hasAccountData()).toBe(false);
  expect(await LocalDatabase.getTradeRecords()).toEqual({
    tradeRecords: [],
    lastRevision: 0,
  });
  expect(await LocalDatabase.getMarketIndexHistoricalPrices("tse")).toEqual({
    prices: {},
    lastRevision: 0,
  });
});

test("neither reads nor writes a newer version of the database, but still clears it", async () => {
  resetAppStateWhenTestEnds();
  // Dexie warns each time it closes a connection for another one.
  vi.spyOn(console, "warn").mockImplementation(() => {});
  await Dexie.delete("taigu");
  const LocalDatabase = await loadLocalDatabase();
  await LocalDatabase.prepareForAccount("1");

  // Another tab opens the newer frontend, which also closes this tab's connection.
  const newer = await openVersion(1000);
  const sync = {
    updates: [BUY_2330],
    deletes: [],
    last_revision: 1,
    is_full_snapshot: true,
  };
  await expect(LocalDatabase.applyTradeRecordSyncResponse(sync)).rejects.toThrow();
  await expect(LocalDatabase.getTradeRecords()).rejects.toThrow();
  await expect(LocalDatabase.prepareForAccount("2")).rejects.toThrow();
  await expect(
    LocalDatabase.applyMarketIndexHistoricalPricesSyncResponse("tse", {
      data: [{ date: "2026-12-01", price: 1 }],
      last_revision: 1,
    }),
  ).rejects.toThrow();
  await expect(LocalDatabase.getMarketIndexHistoricalPrices("tse")).rejects.toThrow();
  expect(await newer.table("tradeRecords").count()).toBe(0);
  expect(await newer.table("marketIndexHistoricalPrices").count()).toBe(0);

  expect(await LocalDatabase.hasAccountData()).toBe(true);
  await LocalDatabase.clearAll();
  expect(await LocalDatabase.hasAccountData()).toBe(false);
  newer.close();
  await Dexie.delete("taigu");
});

test("still uses the database after an older frontend has added its missing index", async () => {
  resetAppStateWhenTestEnds();
  // Dexie reports the index, and that it closes a connection for another one.
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "debug").mockImplementation(() => {});
  await Dexie.delete("taigu");
  const LocalDatabase = await loadLocalDatabase();
  await LocalDatabase.prepareForAccount("1");
  const [{ version: currentVersion = 0 }] = await indexedDB.databases();

  const older = await openVersion(3, {
    ...STORES,
    tradeRecords: `${STORES.tradeRecords}, deal_type`,
  });
  expect(older.backendDB().version).toBe(currentVersion + 1);
  older.close();

  await LocalDatabase.applyTradeRecordSyncResponse({
    updates: [BUY_2330],
    deletes: [],
    last_revision: 1,
    is_full_snapshot: true,
  });
  expect(await LocalDatabase.getTradeRecords()).toEqual({
    tradeRecords: [BUY_2330],
    lastRevision: 1,
  });
});
