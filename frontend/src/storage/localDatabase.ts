import { Dexie, type Table, type Transaction } from "dexie";

import type {
  MarketId,
  MarketIndexHistoricalPricesSyncResponse,
  TradeRecord,
  TradeRecordSyncResponse,
} from "../types";
import {
  assertCurrentSession,
  getDocumentSessionVersion,
  SessionChangedError,
} from "../utils/session";

type Metadata = { key: string; value: number | string };
export type CachedTradeRecords = { tradeRecords: TradeRecord[]; lastRevision: number };
export type CachedMarketIndexHistoricalPrices = {
  prices: { [date: string]: number };
  lastRevision: number;
};

type MarketIndexHistoricalPriceRow = { market: MarketId; date: string; price: number };
type MarketIndexHistoricalPricesLastRevisionRow = {
  market: MarketId;
  lastRevision: number;
};

// Add 1 whenever the format of the stored data changes, also when a change is reverted.
// See architecture/frontend-data.md「資料的格式改變時」.
const DATABASE_VERSION = 4;

class TaiguDatabase extends Dexie {
  tradeRecords!: Table<TradeRecord, number>;
  metadata!: Table<Metadata, string>;
  marketIndexHistoricalPrices!: Table<
    MarketIndexHistoricalPriceRow,
    [MarketId, string]
  >;

  // Kept out of metadata, which holds the account's data and is cleared when
  // the account changes, because the closes are the same for every account.
  marketIndexHistoricalPricesLastRevisions!: Table<
    MarketIndexHistoricalPricesLastRevisionRow,
    MarketId
  >;

  public constructor() {
    super("taigu");
    this.version(DATABASE_VERSION)
      .stores({
        tradeRecords: "id, [deal_time+id], sid",
        metadata: "key",
        marketIndexHistoricalPrices: "[market+date]",
        marketIndexHistoricalPricesLastRevisions: "market",
      })
      .upgrade((transaction) =>
        Promise.all(
          transaction.storeNames.map((name) => transaction.table(name).clear()),
        ),
      );
  }
}

/**
 * Throws in a tab that still runs an older frontend after another tab has changed the
 * format: Dexie opens the newer database there and would store data in the old format.
 */
function assertFormat(transaction: Transaction): void {
  // Dexie stores its version numbers multiplied by 10. It adds 1 to the stored number
  // when an older frontend opens the database and an index or a table it declares is
  // gone, which does not change the format.
  const storedVersion = Math.floor(transaction.idbtrans.db.version / 10);
  if (storedVersion > DATABASE_VERSION) {
    throw new Error(
      `The database has version ${storedVersion}, newer than ${DATABASE_VERSION}`,
    );
  }
}

const database = new TaiguDatabase();
const accountIdKey = "accountId";
const tradeRecordsLastRevisionKey = "tradeRecordsLastRevision";

export default class LocalDatabase {
  private static accountVersion: string | null = null;

  public static async hasAccountData(): Promise<boolean> {
    return (await database.metadata.get(accountIdKey)) !== undefined;
  }

  public static invalidateAccount(): void {
    LocalDatabase.accountVersion = null;
  }

  private static assertAccount(): void {
    if (LocalDatabase.accountVersion === null) {
      throw new SessionChangedError("Account session changed");
    }
    assertCurrentSession(LocalDatabase.accountVersion);
  }

  public static async prepareForAccount(accountId: string): Promise<void> {
    const version = getDocumentSessionVersion();
    const cachedAccountId = await database.transaction(
      "r",
      database.metadata,
      async (transaction) => {
        assertFormat(transaction);
        return (await database.metadata.get(accountIdKey))?.value;
      },
    );
    if (cachedAccountId !== accountId) {
      await database.transaction(
        "rw",
        database.tradeRecords,
        database.metadata,
        async (transaction) => {
          assertFormat(transaction);
          assertCurrentSession(version);
          await database.tradeRecords.clear();
          await database.metadata.clear();
          await database.metadata.put({ key: accountIdKey, value: accountId });
        },
      );
    }
    assertCurrentSession(version);
    LocalDatabase.accountVersion = version;
  }

  /** Works on a newer database too, so that a tab with an older frontend can log out. */
  public static async clearAll(): Promise<void> {
    await database.transaction(
      "rw",
      database.tradeRecords,
      database.metadata,
      async () => {
        await database.tradeRecords.clear();
        await database.metadata.clear();
      },
    );
  }

  public static async getTradeRecords(): Promise<CachedTradeRecords> {
    return await database.transaction(
      "r",
      database.tradeRecords,
      database.metadata,
      async (transaction) => {
        assertFormat(transaction);
        const lastRevision = (await database.metadata.get(tradeRecordsLastRevisionKey))
          ?.value;
        return {
          tradeRecords: await database.tradeRecords.toArray(),
          lastRevision: typeof lastRevision === "number" ? lastRevision : 0,
        };
      },
    );
  }

  public static async applyTradeRecordSyncResponse(
    response: TradeRecordSyncResponse,
  ): Promise<void> {
    await database.transaction(
      "rw",
      database.tradeRecords,
      database.metadata,
      async (transaction) => {
        assertFormat(transaction);
        LocalDatabase.assertAccount();
        if (response.is_full_snapshot) {
          await database.tradeRecords.clear();
        }
        if (response.deletes.length > 0) {
          await database.tradeRecords.bulkDelete(response.deletes);
        }
        if (response.updates.length > 0) {
          await database.tradeRecords.bulkPut(response.updates);
        }
        await database.metadata.put({
          key: tradeRecordsLastRevisionKey,
          value: response.last_revision,
        });
      },
    );
  }

  public static async getMarketIndexHistoricalPrices(
    market: MarketId,
  ): Promise<CachedMarketIndexHistoricalPrices> {
    return await database.transaction(
      "r",
      database.marketIndexHistoricalPrices,
      database.marketIndexHistoricalPricesLastRevisions,
      async (transaction) => {
        assertFormat(transaction);
        const rows = await database.marketIndexHistoricalPrices
          .where("[market+date]")
          .between([market, Dexie.minKey], [market, Dexie.maxKey])
          .toArray();
        const lastRevision =
          (await database.marketIndexHistoricalPricesLastRevisions.get(market))
            ?.lastRevision ?? 0;
        return {
          prices: Object.fromEntries(rows.map((row) => [row.date, row.price])),
          lastRevision,
        };
      },
    );
  }

  public static async applyMarketIndexHistoricalPricesSyncResponse(
    market: MarketId,
    response: MarketIndexHistoricalPricesSyncResponse,
  ): Promise<void> {
    await database.transaction(
      "rw",
      database.marketIndexHistoricalPrices,
      database.marketIndexHistoricalPricesLastRevisions,
      async (transaction) => {
        assertFormat(transaction);
        await database.marketIndexHistoricalPrices.bulkPut(
          response.data.map((row) => ({ market, date: row.date, price: row.price })),
        );
        await database.marketIndexHistoricalPricesLastRevisions.put({
          market,
          lastRevision: response.last_revision,
        });
      },
    );
  }
}
