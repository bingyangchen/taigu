import * as VisuallyHidden from "@radix-ui/react-visually-hidden";
import React, {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNavigate } from "react-router-dom";

import {
  EmptyState,
  LiveIndicator,
  LoadFailedState,
  RoundButton,
  SearchKeywordInput,
  SegmentedControl,
  Skeleton,
  SpeedDial,
} from "../../../components";
import { useAddOrSearchOpener } from "../../../components/AddOrSearchModal/AddOrSearchModal";
import { makeAddOrSearchPath } from "../../../components/AddOrSearchModal/addOrSearchPath";
import RippleButton from "../../../components/Ripple/RippleButton";
import { formatStockChange } from "../../../components/stockPriceFormat";
import * as Icons from "../../../icons";
import { useAppDispatch, useAppSelector } from "../../../redux/hooks";
import {
  type AccountDataKind,
  useLoadStatus,
} from "../../../redux/slices/LoadStatusSlice";
import {
  changeMarketPageSubpage,
  changeMarketSearchText,
  changeMarketSort,
  updateHeaderTitle,
} from "../../../redux/slices/MainPageSlice";
import {
  fetchStockInfo,
  type PriceRefreshStatus,
} from "../../../redux/slices/StockInfoSlice";
import type {
  MarketSort,
  MarketSortKey,
  MarketTab,
  SortDirection,
  TradePlan,
} from "../../../types";
import Env from "../../../utils/env";
import {
  DELISTED_TEXT,
  getAllMarketSids,
  getDailyDirection,
  getPlanGap,
  getStockName,
  makeVisibleMarketStocks,
  type MarketStockValues,
} from "../../../utils/market";
import { useIsNarrowLayout } from "../../../utils/mediaQuery";
import { useMarketRefreshAfterRestore } from "../../../utils/network";
import { formatHeldShares } from "../../../utils/recordEditor";
import { useIsInTradingSession } from "../../../utils/tradingSession";
import { useIsWidthAtLeast } from "../../../utils/useIsWidthAtLeast";
import { useLatestRef } from "../../../utils/useLatestRef";
import styles from "./Market.module.scss";
import {
  formatClose,
  formatVolume,
  formatXirr,
  getChangeTone,
  getPriceTone,
  getReturnTone,
  type MarketRow,
  SKELETON_ROW_COUNT,
  type Tone,
  toneToChangeWord,
} from "./marketRow";
import MarketTable from "./MarketTable";

interface SortOption {
  /** The direction a click on the column's header sorts in, unless it is the sorted one. */
  firstDirection: SortDirection;
  directionToLabel: Record<SortDirection, string>;

  /** What the narrow menu shows for the first direction, where the full label is long. */
  shortLabel?: string;
}

const sortKeyToOption: Record<MarketSortKey, SortOption> = {
  name: {
    firstDirection: "asc",
    directionToLabel: { asc: "名稱", desc: "名稱筆畫多到少" },
  },
  price: {
    firstDirection: "desc",
    directionToLabel: { desc: "價格高到低", asc: "價格低到高" },
  },
  fluct: {
    firstDirection: "desc",
    directionToLabel: { desc: "今日漲跌幅", asc: "今日漲跌幅小到大" },
    shortLabel: "漲跌幅",
  },
  shares: {
    firstDirection: "desc",
    directionToLabel: { desc: "庫存多到少", asc: "庫存少到多" },
  },
  marketValue: {
    firstDirection: "desc",
    directionToLabel: { desc: "市值高到低", asc: "市值低到高" },
    shortLabel: "市值",
  },
  xirr: {
    firstDirection: "desc",
    directionToLabel: { desc: "年化報酬率高到低", asc: "年化報酬率低到高" },
    shortLabel: "年化報酬率",
  },
  volume: {
    firstDirection: "desc",
    directionToLabel: { desc: "成交量大到小", asc: "成交量小到大" },
    shortLabel: "成交量",
  },
};

// The sorts the menu of the two-line rows offers on each tab (FAV-R8).
const tabToMenuSortKeys: Record<MarketTab, MarketSortKey[]> = {
  holding: ["marketValue", "xirr", "fluct", "name"],
  favorites: ["fluct", "volume", "name"],
};

// Below this content width the table's columns no longer fit (FAV-R14). In rem, so
// enlarged text needs more room, as the columns' text does.
const TABLE_MIN_WIDTH_REM = 36;

const makeSortOptionValue = ({ key, direction }: MarketSort): string =>
  `${key}:${direction}`;

function parseSortOptionValue(value: string): MarketSort {
  const [key, direction] = value.split(":");
  if (
    !Object.hasOwn(sortKeyToOption, key) ||
    (direction !== "asc" && direction !== "desc")
  ) {
    throw new Error(`Unknown sort option: ${value}`);
  }
  return { key: key as MarketSortKey, direction };
}

function getSortLabel({ key, direction }: MarketSort): string {
  const option = sortKeyToOption[key];
  return direction === option.firstDirection && option.shortLabel
    ? option.shortLabel
    : option.directionToLabel[direction];
}

const planDistanceThreshold = 0.05;

// REC-R29: the data each tab shows, the plans for PLAN-R14's distance included.
const tabToUsedDataKinds: Record<MarketTab, AccountDataKind[]> = {
  holding: ["tradeRecords", "cashDividendRecords"],
  favorites: ["favorites", "tradePlans", "tradeRecords"],
};

function Market() {
  const isWaitingTradeRecords = useAppSelector((state) => state.tradeRecord.isWaiting);
  const sidTradeRecordsMap = useAppSelector(
    (state) => state.tradeRecord.sidTradeRecordsMap,
  );
  const sidInventoryMap = useAppSelector((state) => state.tradeRecord.sidInventoryMap);
  const sidSharesMap = useAppSelector((state) => state.tradeRecord.sidSharesMap);
  const cashDividendRecords = useAppSelector(
    (state) => state.cashDividend.cashDividendRecords,
  );
  const favorites = useAppSelector((state) => state.memo.favorites);
  const marketPageSubpageName = useAppSelector(
    (state) => state.mainPage.marketPageSubpageName,
  );
  const marketSearchText = useAppSelector((state) => state.mainPage.marketSearchText);
  const marketTabToSort = useAppSelector((state) => state.mainPage.marketTabToSort);
  const sidStockInfoMap = useAppSelector((state) => state.stockInfo.sidStockInfoMap);
  const tradePlans = useAppSelector((state) => state.tradePlan.tradePlans);
  const subscription = useAppSelector((state) => state.account.subscription);
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { openAddOrSearch, addOrSearchModal } = useAddOrSearchOpener();
  const isNarrowLayout = useIsNarrowLayout();
  const mainRef = useRef<HTMLDivElement>(null);
  const hasRoomForTable = useIsWidthAtLeast(mainRef, TABLE_MIN_WIDTH_REM);
  const holdingPriceStatus = useAppSelector(
    (state) => state.stockInfo.holdingPriceStatus,
  );
  const taiexDate = useAppSelector(
    (state) => state.stockInfo.marketIndexRealtimeDates.tse,
  );
  const isInTradingSession = useIsInTradingSession(taiexDate);
  const [favoritePriceStatus, setFavoritePriceStatus] =
    useState<PriceRefreshStatus>("idle");
  const [isRefreshingFavorites, setIsRefreshingFavorites] = useState(false);

  const renderMetrics = (activeTab: MarketTab): React.ReactNode => {
    const allSids = getAllMarketSids(activeTab, sidInventoryMap, favorites);
    const upCount = allSids.filter(
      (sid) => getDailyDirection(sidStockInfoMap[sid]) > 0,
    ).length;
    const downCount = allSids.filter(
      (sid) => getDailyDirection(sidStockInfoMap[sid]) < 0,
    ).length;
    const countLabel = activeTab === "favorites" ? "關注檔數" : "持股檔數";
    const count =
      activeTab === "favorites"
        ? favorites.length
        : Object.keys(sidInventoryMap).length;
    return (
      <>
        {renderMetric(countLabel, count.toLocaleString())}
        {renderMetric(
          "今日上漲",
          upCount.toLocaleString(),
          upCount > 0 ? "up" : "neutral",
        )}
        {renderMetric(
          "今日下跌",
          downCount.toLocaleString(),
          downCount > 0 ? "down" : "neutral",
        )}
      </>
    );
  };

  const renderMetric = (
    label: string,
    value: string,
    tone: Tone = "neutral",
  ): React.ReactNode => {
    return (
      <div className={styles.metric}>
        <span>{label}</span>
        <strong className={styles[tone]}>{value}</strong>
      </div>
    );
  };

  const makeMarketRow = (stock: MarketStockValues, tab: MarketTab): MarketRow => {
    const { sid, close, fluctPrice, isDelisted } = stock;
    return {
      ...stock,
      name: getStockName(sid, sidStockInfoMap, sidTradeRecordsMap),
      changeText: isDelisted
        ? DELISTED_TEXT
        : close === null
          ? "--"
          : formatStockChange(fluctPrice, close - fluctPrice),
      // Only the 關注 tab shows how far a stock is from its plans (PLAN-R14).
      planText: tab === "favorites" ? makeNearestPlanText(sid) : null,
    };
  };

  const renderStockList = (
    activeTab: MarketTab,
    allSids: string[],
    visibleStocks: MarketStockValues[],
    isLoading: boolean,
    isTableLayout: boolean,
  ): React.ReactNode => {
    if (!isLoading && allSids.length === 0) {
      return renderEmptyState(activeTab);
    }
    if (!isLoading && visibleStocks.length === 0) {
      return renderNoSearchResults();
    }
    const rows = isLoading
      ? []
      : visibleStocks.map((stock) => makeMarketRow(stock, activeTab));
    return (
      <div className={styles.list_card}>
        <div className={styles.list_scroller} data-page-scroll>
          {isTableLayout ? (
            <MarketTable
              tab={activeTab}
              rows={rows}
              isLoading={isLoading}
              sort={marketTabToSort[activeTab]}
              onSortChange={(key) => handleColumnSort(activeTab, key)}
              makeDetailPath={(sid) => makeDetailPath(activeTab, sid)}
            />
          ) : isLoading ? (
            renderSkeletonRows()
          ) : (
            rows.map((row) => renderListRow(activeTab, row))
          )}
        </div>
      </div>
    );
  };

  const renderListRow = (activeTab: MarketTab, row: MarketRow): React.ReactNode => {
    const accessibleLabel =
      activeTab === "holding"
        ? makeHoldingAccessibleLabel(row)
        : makeFavoriteAccessibleLabel(row);

    return (
      <RippleButton
        key={row.sid}
        aria-label={accessibleLabel}
        data-scroll-anchor={`${activeTab}/${row.sid}`}
        className={styles.list_row}
        onClick={() => navigate(makeDetailPath(activeTab, row.sid))}
      >
        <div className={styles.row_line1}>
          <div className={styles.row_company}>
            <strong className={styles.row_stock_name}>{row.name}</strong>
            <span className={styles.row_stock_sid}>{row.sid}</span>
          </div>
          <strong className={styles.row_close_price}>{formatClose(row.close)}</strong>
        </div>

        <div className={styles.row_line2}>
          {activeTab === "holding" ? (
            <div className={styles.row_summary}>
              <span>庫存 {formatHeldShares(row.shares)}</span>
              <span className={styles.row_dot}>·</span>
              <span>年化報酬率 </span>
              <strong
                className={`${styles.row_return_value} ${styles[getReturnTone(row.xirr)]}`}
              >
                {formatXirr(row.xirr)}
              </strong>
            </div>
          ) : (
            <div className={styles.row_summary}>
              {row.planText ? (
                <span className={styles.row_plan_text}>計畫：{row.planText}</span>
              ) : (
                <span>成交量 {formatVolume(row.volume)}</span>
              )}
            </div>
          )}

          <span className={`${styles.row_change} ${styles[getChangeTone(row)]}`}>
            {row.changeText}
          </span>
        </div>
      </RippleButton>
    );
  };

  const renderEmptyState = (activeTab: MarketTab): React.ReactNode => {
    if (activeTab === "holding") {
      return (
        <EmptyState
          icon={<Icons.IconBriefcase sideLength="32" />}
          title="還沒有持股"
          description="新增買進的交易紀錄後，這裡會整理你的庫存、成本與年化報酬率。"
          actions={[
            {
              label: "新增交易紀錄",
              onClick: () => navigate(makeAddOrSearchPath("createTradeRecord")),
            },
          ]}
        />
      );
    }
    return (
      <EmptyState
        icon={<Icons.IconHeart sideLength="32" />}
        title="還沒有關注的股票"
        description="到個股詳情頁點選愛心，就能把常看的股票集中在這裡追蹤。"
        actions={[{ label: "搜尋股票", onClick: () => openAddOrSearch("search") }]}
      />
    );
  };

  const renderNoSearchResults = (): React.ReactNode => {
    return (
      <EmptyState
        icon={<Icons.IconMagnifier sideLength="32" />}
        title="找不到符合的股票"
        description="請確認證券代號或名稱是否正確，或清除搜尋條件。"
        actions={[{ label: "清除搜尋", onClick: clearSearch }]}
      />
    );
  };

  const renderSkeletonRows = (): React.ReactNode => {
    return Array.from({ length: SKELETON_ROW_COUNT }, (_, index) => (
      <div key={index} className={`${styles.list_row} ${styles.skeleton_row}`}>
        <div className={styles.row_line1}>
          <Skeleton width="40%" height={16} />
          <Skeleton width="22%" height={16} />
        </div>
        <div className={styles.row_line2}>
          <Skeleton width="48%" height={14} />
          <Skeleton width="30%" height={14} />
        </div>
      </div>
    ));
  };

  const renderUpdateFailure = (): React.ReactNode => {
    if (favoritePriceStatus !== "failed" || marketPageSubpageName !== "favorites") {
      return null;
    }
    return (
      <div className={styles.update_failure}>
        <span title="暫時無法取得最新價格，已保留上次資料。">更新失敗</span>
        <RoundButton
          className={styles.retry_button}
          hint_text="重新整理關注的股票價格"
          onClick={fetchFavoriteStockInfo}
        >
          ↻
        </RoundButton>
      </div>
    );
  };

  const renderSortMenu = (activeTab: MarketTab): React.ReactNode => {
    const sort = marketTabToSort[activeTab];
    const menuSorts = tabToMenuSortKeys[activeTab].map((key) => ({
      key,
      direction: sortKeyToOption[key].firstDirection,
    }));

    // A sort chosen on the table that the menu lacks still shows as the menu's value.
    const isSortInMenu = menuSorts.some(
      (menuSort) => menuSort.key === sort.key && menuSort.direction === sort.direction,
    );
    const options = isSortInMenu ? menuSorts : [sort, ...menuSorts];
    return (
      <div className={styles.sort_menu}>
        <select
          aria-label="排序股票"
          value={makeSortOptionValue(sort)}
          onChange={(event) =>
            dispatch(
              changeMarketSort({
                tab: activeTab,
                sort: parseSortOptionValue(event.target.value),
              }),
            )
          }
        >
          {options.map((option) => (
            <option
              key={makeSortOptionValue(option)}
              value={makeSortOptionValue(option)}
            >
              {sortKeyToOption[option.key].directionToLabel[option.direction]}
            </option>
          ))}
        </select>
        <span className={styles.sort_label}>{getSortLabel(sort)}</span>
      </div>
    );
  };

  const fetchFavoriteStockInfo = async (): Promise<void> => {
    if (favorites.length === 0) return;
    setIsRefreshingFavorites(true);
    try {
      await dispatch(fetchStockInfo(favorites)).unwrap();
      setFavoritePriceStatus("ready");
    } catch {
      setFavoritePriceStatus("failed");
    }
    setIsRefreshingFavorites(false);
  };

  const handleSubpageChange = (value: string): void => {
    const nextTab = value === "favorites" ? "favorites" : "holding";
    dispatch(changeMarketPageSubpage(nextTab));
    if (nextTab === "favorites") {
      fetchFavoriteStockInfo();
    }
  };

  const clearSearch = (): void => {
    dispatch(changeMarketSearchText(""));
  };

  // A click on the sorted column's header reverses it; on another, it sorts by that
  // column in the column's own first direction (FAV-R8).
  const handleColumnSort = (activeTab: MarketTab, key: MarketSortKey): void => {
    const sort = marketTabToSort[activeTab];
    const direction =
      sort.key === key
        ? sort.direction === "asc"
          ? "desc"
          : "asc"
        : sortKeyToOption[key].firstDirection;
    dispatch(changeMarketSort({ tab: activeTab, sort: { key, direction } }));
  };

  const makeNearestPlanText = (sid: string): string | null => {
    const nearestPlan = tradePlans
      .filter((plan) => plan.sid === sid)
      .map((plan) => ({ plan, distance: getPlanGap(plan, sidStockInfoMap[sid]) }))
      .filter(
        (candidate): candidate is { plan: TradePlan; distance: number } =>
          candidate.distance !== null,
      )
      .sort((left, right) => left.distance - right.distance)[0];
    if (!nearestPlan || nearestPlan.distance > planDistanceThreshold) return null;
    const planType = nearestPlan.plan.plan_type === "buy" ? "買進價" : "賣出價";
    return `距${planType} ${(nearestPlan.distance * 100).toFixed(1)}%`;
  };

  const getTitle = (activeTab: MarketTab): string => {
    return activeTab === "holding" ? "持股" : "關注";
  };

  const makeAccessibleChangeText = (row: MarketRow): string => {
    if (row.isDelisted) return DELISTED_TEXT;
    if (row.close === null) return "還沒有價格";
    if (row.fluctPrice === 0) return "今日持平";
    const change = `${toneToChangeWord[getPriceTone(row.fluctPrice)]} ${Math.abs(row.fluctPrice).toFixed(2)}`;
    return row.absoluteChangeRate === null
      ? change
      : `${change}，${(row.absoluteChangeRate * 100).toFixed(2)}%`;
  };

  const makeAccessiblePriceText = (row: MarketRow): string => {
    return row.close === null ? "尚未取得價格" : `目前價格 ${formatClose(row.close)}`;
  };

  // A stock without a price has no volume either, which its price text already says.
  const makeAccessibleVolumeText = (row: MarketRow): string | null => {
    if (row.volume !== null) return `成交量 ${formatVolume(row.volume)}`;
    return row.close === null || row.isDelisted ? null : "目前還沒有成交";
  };

  const makeHoldingAccessibleLabel = (row: MarketRow): string => {
    return [
      `${row.name} ${row.sid}`,
      makeAccessiblePriceText(row),
      makeAccessibleChangeText(row),
      `庫存 ${formatHeldShares(row.shares)}`,
      `年化報酬率 ${formatXirr(row.xirr)}`,
    ].join("，");
  };

  const makeFavoriteAccessibleLabel = (row: MarketRow): string => {
    return [
      `${row.name} ${row.sid}`,
      makeAccessiblePriceText(row),
      makeAccessibleChangeText(row),
      makeAccessibleVolumeText(row),
      row.planText,
    ]
      .filter((text) => text !== null)
      .join("，");
  };

  const makeDetailPath = (activeTab: MarketTab, sid: string): string => {
    return `${Env.frontendRootPath}market/${activeTab}/${sid}`;
  };

  // The refresh timer is set up once, so it reads the tab and the favorites of the
  // latest render, and keeps the interval of the plan the page opened with.
  const latestRenderRef = useLatestRef({
    marketPageSubpageName,
    fetchFavoriteStockInfo,
    refreshIntervalMs: subscription.market_refresh_interval_seconds * 1000,
  });
  const restartRefreshRef = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    dispatch(updateHeaderTitle(null));
    const { marketPageSubpageName: initialTab, refreshIntervalMs } =
      latestRenderRef.current;
    if (initialTab === "favorites") {
      void latestRenderRef.current.fetchFavoriteStockInfo();
    }
    const refreshFavorites = (): void => {
      if (latestRenderRef.current.marketPageSubpageName === "favorites") {
        void latestRenderRef.current.fetchFavoriteStockInfo();
      }
    };
    let timer = setInterval(refreshFavorites, refreshIntervalMs);
    restartRefreshRef.current = () => {
      clearInterval(timer);
      refreshFavorites();
      timer = setInterval(refreshFavorites, refreshIntervalMs);
    };
    return () => {
      clearInterval(timer);
      restartRefreshRef.current = null;
    };
  }, [dispatch, latestRenderRef]);
  useMarketRefreshAfterRestore(() => restartRefreshRef.current?.());

  // The favorites that a retry loads after the page opened come without prices.
  const hasLoadedFavorites = useAppSelector((state) => state.memo.hasLoadedFavorites);
  const hadLoadedFavoritesRef = useRef(hasLoadedFavorites);
  useEffect(() => {
    if (
      hasLoadedFavorites &&
      !hadLoadedFavoritesRef.current &&
      latestRenderRef.current.marketPageSubpageName === "favorites"
    ) {
      void latestRenderRef.current.fetchFavoriteStockInfo();
    }
    hadLoadedFavoritesRef.current = hasLoadedFavorites;
  }, [hasLoadedFavorites, latestRenderRef]);

  const activeTab = marketPageSubpageName;
  const loadStatus = useLoadStatus(tabToUsedDataKinds[activeTab]);
  const allSids = getAllMarketSids(activeTab, sidInventoryMap, favorites);
  const sort = marketTabToSort[activeTab];

  // Kept between renders that change none of these, since each holding's XIRR is costly.
  const visibleStocks = useMemo(
    () =>
      makeVisibleMarketStocks({
        tab: activeTab,
        searchText: marketSearchText,
        sort,
        sidInventoryMap,
        sidSharesMap,
        favorites,
        sidStockInfoMap,
        sidTradeRecordsMap,
        cashDividendRecords,
      }),
    [
      activeTab,
      marketSearchText,
      sort,
      sidInventoryMap,
      sidSharesMap,
      favorites,
      sidStockInfoMap,
      sidTradeRecordsMap,
      cashDividendRecords,
    ],
  );
  const isTableLayout = !isNarrowLayout && hasRoomForTable;
  const isLive =
    isInTradingSession &&
    allSids.length > 0 &&
    (activeTab === "holding" ? holdingPriceStatus : favoritePriceStatus) === "ready";
  const isLoading =
    (activeTab === "holding" && isWaitingTradeRecords) ||
    (activeTab === "favorites" &&
      isRefreshingFavorites &&
      allSids.length > 0 &&
      visibleStocks.every((stock) => !(stock.sid in sidStockInfoMap)));
  const searchKeyword = marketSearchText.trim();

  return (
    <div
      ref={mainRef}
      className={styles.main}
      data-scroll-view-key={JSON.stringify([activeTab, searchKeyword.toLowerCase()])}
    >
      <h1 className={styles.page_title}>{getTitle(activeTab)}</h1>
      <section className={styles.summary_panel}>
        <div className={styles.tab_row}>
          <SegmentedControl
            label="市場資料分類"
            optionWidth="80px"
            options={[
              { label: "持股", value: "holding" },
              { label: "關注", value: "favorites" },
            ]}
            value={activeTab}
            onChange={handleSubpageChange}
          />
          {isLive && <LiveIndicator subject="價格" />}
          {renderUpdateFailure()}
        </div>
        {!loadStatus.failure && (
          <div className={styles.metrics}>{renderMetrics(activeTab)}</div>
        )}
      </section>

      {loadStatus.failure ? (
        <LoadFailedState failure={loadStatus.failure} />
      ) : (
        <>
          {/* An empty tab has nothing to search or sort. */}
          {(isLoading || allSids.length > 0) && (
            <section className={styles.control_bar} aria-label="搜尋與排序">
              <div className={styles.search_box}>
                <SearchKeywordInput
                  aria-label="搜尋股票"
                  placeholder="輸入證券代號或名稱"
                  keyword={marketSearchText}
                  onChange={(keyword) => dispatch(changeMarketSearchText(keyword))}
                />
              </div>

              {/* The table's column headers sort it, so the menu would repeat them. */}
              {!isTableLayout && renderSortMenu(activeTab)}
            </section>
          )}

          {/* Announces what a search leaves, rather than every price refresh of the list. */}
          <VisuallyHidden.Root aria-live="polite">
            {searchKeyword && !isLoading && allSids.length > 0
              ? `顯示 ${visibleStocks.length} 檔`
              : ""}
          </VisuallyHidden.Root>
          <section className={styles.stock_list} aria-label={getTitle(activeTab)}>
            {renderStockList(
              activeTab,
              allSids,
              visibleStocks,
              isLoading,
              isTableLayout,
            )}
          </section>
        </>
      )}
      <SpeedDial />
      {addOrSearchModal}
    </div>
  );
}

export default memo(Market);
