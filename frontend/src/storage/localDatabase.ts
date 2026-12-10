import { Dexie, type Table } from "dexie";

import type {
  MarketId,
  MarketIndexHistorySyncResponse,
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
const marketIndexHistoryRevisionKey = (market: MarketId): string =>
  `marketIndexHistoryRevision:${market}`;

type MarketIndexHistoricalPriceRow = {
  market: MarketIndexHistoryCacheKey;
  date: string;
  price: number;
};

class TaiguDatabase extends Dexie {
  tradeRecords!: Table<TradeRecord, number>;
  metadata!: Table<Metadata, string>;
  marketIndexHistoricalPrices!: Table<
    MarketIndexHistoricalPriceRow,
    [MarketIndexHistoryCacheKey, string]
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
    if (LocalDatabase.accountVersion === null)
      throw new SessionChangedError("Account session changed");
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

  public static async getMarketIndexHistory(
    market: MarketId,
  ): Promise<{ prices: { [date: string]: number }; revision: number }> {
    const key = marketIndexHistoryCacheKey(market);
    return await database.transaction(
      "r",
      database.marketIndexHistoricalPrices,
      database.metadata,
      async () => {
        const rows = await database.marketIndexHistoricalPrices
          .where("[market+date]")
          .between([key, Dexie.minKey], [key, Dexie.maxKey])
          .toArray();
        const revision = (
          await database.metadata.get(marketIndexHistoryRevisionKey(market))
        )?.value;
        return {
          prices: Object.fromEntries(rows.map((row) => [row.date, row.price])),
          // Without a revision, for example after the metadata is cleared, the
          // client syncs every close again, which replaces the cached ones.
          revision: typeof revision === "number" ? revision : 0,
        };
      },
    );
  }

  public static async applyMarketIndexHistorySyncResponse(
    market: MarketId,
    response: MarketIndexHistorySyncResponse,
  ): Promise<void> {
    await database.transaction(
      "rw",
      database.marketIndexHistoricalPrices,
      database.metadata,
      async () => {
        await database.marketIndexHistoricalPrices.bulkPut(
          response.data.map((row) => ({
            market: marketIndexHistoryCacheKey(market),
            date: row.date,
            price: row.price,
          })),
        );
        await database.metadata.put({
          key: marketIndexHistoryRevisionKey(market),
          value: response.revision,
        });
      },
    );
  }
}
