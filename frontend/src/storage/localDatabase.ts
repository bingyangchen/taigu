import { Dexie, type Table } from "dexie";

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
type MarketIndexHistoryCacheKey = MarketId | `exchange-date:${MarketId}`;

// Legacy rows used the browser's local date and could be a day early.
const marketIndexHistoryCacheKey = (market: MarketId): MarketIndexHistoryCacheKey =>
  `exchange-date:${market}`;
export type CachedMarketIndexHistoricalPrices = {
  prices: { [date: string]: number };
  lastRevision: number;
};

type MarketIndexHistoricalPriceRow = {
  market: MarketIndexHistoryCacheKey;
  date: string;
  price: number;
};
type MarketIndexHistoricalPricesLastRevisionRow = {
  market: MarketIndexHistoryCacheKey;
  lastRevision: number;
};

class TaiguDatabase extends Dexie {
  tradeRecords!: Table<TradeRecord, number>;
  metadata!: Table<Metadata, string>;
  marketIndexHistoricalPrices!: Table<
    MarketIndexHistoricalPriceRow,
    [MarketIndexHistoryCacheKey, string]
  >;

  // Kept out of metadata, which holds the account's data and is cleared when
  // the account changes, because the closes are the same for every account.
  marketIndexHistoricalPricesLastRevisions!: Table<
    MarketIndexHistoricalPricesLastRevisionRow,
    MarketIndexHistoryCacheKey
  >;

  public constructor() {
    super("taigu");
    this.version(1).stores({
      tradeRecords: "id, [deal_time+id], sid",
      metadata: "key",
    });
    this.version(2).stores({
      tradeRecords: "id, [deal_time+id], sid",
      metadata: "key",
      marketIndexHistoricalPrices: "[market+date]",
    });
    this.version(3).stores({
      tradeRecords: "id, [deal_time+id], sid",
      metadata: "key",
      marketIndexHistoricalPrices: "[market+date]",
      marketIndexHistoricalPricesLastRevisions: "market",
    });
  }
}

const database = new TaiguDatabase();
const accountIdKey = "accountId";
const tradeRecordsCacheVersion = 1;
const tradeRecordsCacheVersionKey = "tradeRecordsCacheVersion";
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
    const cachedAccountId = (await database.metadata.get(accountIdKey))?.value;
    const cachedTradeRecordsCacheVersion = (
      await database.metadata.get(tradeRecordsCacheVersionKey)
    )?.value;
    if (
      cachedAccountId === accountId &&
      cachedTradeRecordsCacheVersion === tradeRecordsCacheVersion
    ) {
      assertCurrentSession(version);
      LocalDatabase.accountVersion = version;
      return;
    }

    await database.transaction(
      "rw",
      database.tradeRecords,
      database.metadata,
      async () => {
        assertCurrentSession(version);
        await database.tradeRecords.clear();
        await database.metadata.clear();
        await database.metadata.put({ key: accountIdKey, value: accountId });
        await database.metadata.put({
          key: tradeRecordsCacheVersionKey,
          value: tradeRecordsCacheVersion,
        });
      },
    );
    assertCurrentSession(version);
    LocalDatabase.accountVersion = version;
  }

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

  public static async getTradeRecords(): Promise<TradeRecord[]> {
    return await database.tradeRecords.orderBy("[deal_time+id]").reverse().toArray();
  }

  public static async getTradeRecordsLastRevision(): Promise<number> {
    const value = (await database.metadata.get(tradeRecordsLastRevisionKey))?.value;
    return typeof value === "number" ? value : 0;
  }

  public static async applyTradeRecordSyncResponse(
    response: TradeRecordSyncResponse,
  ): Promise<TradeRecord[]> {
    await database.transaction(
      "rw",
      database.tradeRecords,
      database.metadata,
      async () => {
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
    return await LocalDatabase.getTradeRecords();
  }

  public static async upsertTradeRecord(record: TradeRecord): Promise<void> {
    await database.transaction("rw", database.tradeRecords, async () => {
      LocalDatabase.assertAccount();
      await database.tradeRecords.put(record);
    });
  }

  public static async deleteTradeRecord(id: number | string): Promise<void> {
    await database.transaction("rw", database.tradeRecords, async () => {
      LocalDatabase.assertAccount();
      await database.tradeRecords.delete(Number(id));
    });
  }

  public static async getMarketIndexHistoricalPrices(
    market: MarketId,
  ): Promise<CachedMarketIndexHistoricalPrices> {
    const key = marketIndexHistoryCacheKey(market);
    return await database.transaction(
      "r",
      database.marketIndexHistoricalPrices,
      database.marketIndexHistoricalPricesLastRevisions,
      async () => {
        const rows = await database.marketIndexHistoricalPrices
          .where("[market+date]")
          .between([key, Dexie.minKey], [key, Dexie.maxKey])
          .toArray();
        const lastRevision =
          (await database.marketIndexHistoricalPricesLastRevisions.get(key))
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
      async () => {
        await database.marketIndexHistoricalPrices.bulkPut(
          response.data.map((row) => ({
            market: marketIndexHistoryCacheKey(market),
            date: row.date,
            price: row.price,
          })),
        );
        await database.marketIndexHistoricalPricesLastRevisions.put({
          market: marketIndexHistoryCacheKey(market),
          lastRevision: response.last_revision,
        });
      },
    );
  }
}
