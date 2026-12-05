import React, { memo, useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import {
  LiveIndicator,
  SearchKeywordInput,
  SegmentedControl,
  Skeleton,
  SpeedDial,
} from "../../../components";
import { formatSignedRate, roundRate } from "../../../components/rateFormat";
import { formatStockChange } from "../../../components/stockPriceFormat";
import * as Icons from "../../../icons";
import { useAppDispatch, useAppSelector } from "../../../redux/hooks";
import {
  changeMarketPageSubpage,
  changeMarketSearchText,
  changeMarketSortKey,
  updateHeaderTitle,
} from "../../../redux/slices/MainPageSlice";
import {
  fetchStockInfo,
  type PriceRefreshStatus,
} from "../../../redux/slices/StockInfoSlice";
import type { MarketSortKey, MarketTab, StockInfo } from "../../../types";
import Env from "../../../utils/env";
import {
  getAbsoluteFluctPercent,
  getAllMarketSids,
  getStockName,
  getStockXirr,
  getVisibleMarketSids,
} from "../../../utils/market";
import { useIsNarrowLayout } from "../../../utils/mediaQuery";
import { useMarketRefreshAfterRestore } from "../../../utils/network";
import { formatHeldShares } from "../../../utils/recordEditor";
import { useIsInTradingSession } from "../../../utils/tradingSession";
import { useLatestRef } from "../../../utils/useLatestRef";
import styles from "./Market.module.scss";

const sortLabels: Record<MarketSortKey, string> = {
  marketValue: "市值高到低",
  xirr: "年化報酬率高到低",
  fluct: "今日漲跌幅",
  name: "名稱",
};

const shortSortLabels: Record<MarketSortKey, string> = {
  marketValue: "市值",
  xirr: "年化報酬率",
  fluct: "漲跌幅",
  name: "名稱",
};

const planDistanceThreshold = 0.05;

function getReturnTone(xirr: number): "up" | "down" | "neutral" {
  const shownXirr = roundRate(xirr);
  return shownXirr > 0 ? "up" : shownXirr < 0 ? "down" : "neutral";
}

function Market() {
  const isWaitingTradeRecords = useAppSelector((state) => state.tradeRecord.isWaiting);
  const sidCashInvestedMap = useAppSelector(
    (state) => state.tradeRecord.sidCashInvestedMap,
  );
  const sidTradeRecordsMap = useAppSelector(
    (state) => state.tradeRecord.sidTradeRecordsMap,
  );
  const stockWarehouse = useAppSelector((state) => state.tradeRecord.stockWarehouse);
  const cashDividendRecords = useAppSelector(
    (state) => state.cashDividend.cashDividendRecords,
  );
  const favorites = useAppSelector((state) => state.memo.favorites);
  const marketPageSubpageName = useAppSelector(
    (state) => state.mainPage.marketPageSubpageName,
  );
  const marketSearchText = useAppSelector((state) => state.mainPage.marketSearchText);
  const marketSortKey = useAppSelector((state) => state.mainPage.marketSortKey);
  const sidStockInfoMap = useAppSelector((state) => state.stockInfo.sidStockInfoMap);
  const tradePlans = useAppSelector((state) => state.tradePlan.tradePlans);
  const subscription = useAppSelector((state) => state.account.subscription);
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const isNarrowLayout = useIsNarrowLayout();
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
    const allSids = getAllMarketSids(activeTab, stockWarehouse, favorites);
    const upCount = allSids.filter(
      (sid) => (sidStockInfoMap[sid]?.fluct_price ?? 0) > 0,
    ).length;
    const downCount = allSids.filter(
      (sid) => (sidStockInfoMap[sid]?.fluct_price ?? 0) < 0,
    ).length;
    if (activeTab === "favorites") {
      return (
        <>
          {renderMetric("關注檔數", favorites.length.toLocaleString())}
          {renderMetric("今日上漲", upCount.toLocaleString(), "up")}
          {renderMetric("今日下跌", downCount.toLocaleString(), "down")}
        </>
      );
    }

    return (
      <>
        {renderMetric("持股檔數", Object.keys(stockWarehouse).length.toLocaleString())}
        {renderMetric("今日上漲", upCount.toLocaleString(), "up")}
        {renderMetric("今日下跌", downCount.toLocaleString(), "down")}
      </>
    );
  };

  const renderMetric = (
    label: string,
    value: string,
    tone: "up" | "down" | "neutral" = "neutral",
  ): React.ReactNode => {
    return (
      <div className={styles.metric}>
        <span>{label}</span>
        <strong className={styles[tone]}>{value}</strong>
      </div>
    );
  };

  const renderStockList = (
    activeTab: MarketTab,
    allSids: string[],
    visibleSids: string[],
  ): React.ReactNode => {
    if (allSids.length === 0) {
      return renderEmptyState(activeTab);
    }
    if (visibleSids.length === 0) {
      return renderNoSearchResults();
    }
    return visibleSids.map((sid) => renderStockCard(activeTab, sid));
  };

  const renderStockCard = (activeTab: MarketTab, sid: string): React.ReactNode => {
    const stockInfo = sidStockInfoMap[sid];
    const stockName = stockInfo?.name ?? getFallbackStockName(sid);
    const fluctPrice = stockInfo?.fluct_price ?? 0;
    const close = stockInfo?.close ?? 0;
    const changeText =
      close > 0 ? formatStockChange(fluctPrice, close - fluctPrice) : "--";
    const tone = fluctPrice > 0 ? "up" : fluctPrice < 0 ? "down" : "neutral";
    const accessibleLabel =
      activeTab === "holding"
        ? getHoldingAccessibleLabel(sid, stockInfo)
        : getFavoriteAccessibleLabel(sid, stockInfo);

    if (isNarrowLayout) {
      return renderMobileStockRow(
        activeTab,
        sid,
        stockInfo,
        stockName,
        close,
        changeText,
        tone,
        accessibleLabel,
      );
    }

    return (
      <button
        key={sid}
        aria-label={accessibleLabel}
        data-scroll-anchor={`${activeTab}/${sid}`}
        className={`${styles.stock_card} ${styles[tone]}`}
        type="button"
        onClick={() => navigateToDetail(activeTab, sid)}
      >
        <div className={styles.card_top_row}>
          <div className={styles.company}>
            <strong>{stockName}</strong>
            <span>{sid}</span>
          </div>
          <div className={styles.price_block}>
            <strong>{close > 0 ? close.toLocaleString() : "--"}</strong>
            <span>{changeText}</span>
          </div>
        </div>
        {activeTab === "holding" && renderHoldingChips(sid, stockInfo)}
        {renderMarketSignals(sid, stockInfo)}
      </button>
    );
  };

  const renderMobileStockRow = (
    activeTab: MarketTab,
    sid: string,
    stockInfo: StockInfo | undefined,
    stockName: string,
    close: number,
    changeText: string,
    tone: "up" | "down" | "neutral",
    accessibleLabel: string,
  ): React.ReactNode => {
    const planText = getNearestPlanText(sid, stockInfo);

    let inventory = 0;
    let xirr = 0;
    let returnTone: "up" | "down" | "neutral" = "neutral";
    if (activeTab === "holding") {
      const inventoryCosts = stockWarehouse[sid] ?? [];
      inventory = inventoryCosts.length;
      xirr = getHoldingXirr(sid, stockInfo);
      returnTone = getReturnTone(xirr);
    }

    const volumeText = stockInfo?.quantity ? formatVolume(stockInfo.quantity) : "--";

    return (
      <button
        key={sid}
        aria-label={accessibleLabel}
        data-scroll-anchor={`${activeTab}/${sid}`}
        className={styles.mobile_stock_row}
        type="button"
        onClick={() => navigateToDetail(activeTab, sid)}
      >
        <div className={styles.mobile_row_line1}>
          <div className={styles.mobile_company_info}>
            <strong className={styles.mobile_stock_name}>{stockName}</strong>
            <span className={styles.mobile_stock_sid}>{sid}</span>
          </div>
          <strong className={styles.mobile_close_price}>
            {close > 0 ? close.toLocaleString() : "--"}
          </strong>
        </div>

        <div className={styles.mobile_row_line2}>
          {activeTab === "holding" ? (
            <div className={styles.mobile_holding_summary}>
              <span>庫存 {formatHeldShares(inventory)}</span>
              <span className={styles.mobile_dot}>·</span>
              <span>年化報酬率 </span>
              <strong
                className={`${styles.mobile_return_value} ${styles["text_" + returnTone]}`}
              >
                {formatPercent(xirr)}
              </strong>
            </div>
          ) : (
            <div className={styles.mobile_holding_summary}>
              {planText ? (
                <span className={styles.mobile_plan_text}>計畫：{planText}</span>
              ) : (
                <span>成交量 {volumeText}</span>
              )}
            </div>
          )}

          <span className={`${styles.mobile_change} ${styles["text_" + tone]}`}>
            {changeText}
          </span>
        </div>
      </button>
    );
  };

  const renderHoldingChips = (
    sid: string,
    stockInfo: StockInfo | undefined,
  ): React.ReactNode => {
    const inventoryCosts = stockWarehouse[sid] ?? [];
    const inventory = inventoryCosts.length;
    const averageCost = inventory > 0 ? (sidCashInvestedMap[sid] ?? 0) / inventory : 0;
    const xirr = getHoldingXirr(sid, stockInfo);
    const returnTone = getReturnTone(xirr);

    return (
      <div className={styles.holding_chips}>
        <div>
          <span>庫存</span>
          <strong>{formatHeldShares(inventory)}</strong>
        </div>
        <div>
          <span>平均成本</span>
          <strong>${averageCost.toFixed(2)}</strong>
        </div>
        <div>
          <span>年化報酬率</span>
          <strong className={styles[returnTone]}>{formatPercent(xirr)}</strong>
        </div>
      </div>
    );
  };

  const renderMarketSignals = (
    sid: string,
    stockInfo: StockInfo | undefined,
  ): React.ReactNode => {
    const planText = getNearestPlanText(sid, stockInfo);
    return (
      <div className={styles.market_signals}>
        <span className={styles.volume_text}>{getVolumeText(stockInfo)}</span>
        {planText && <strong className={styles.plan_chip}>{planText}</strong>}
      </div>
    );
  };

  const renderEmptyState = (activeTab: MarketTab): React.ReactNode => {
    const isHolding = activeTab === "holding";
    const EmptyIcon = isHolding ? Icons.IconBriefcase : Icons.IconHeart;
    return (
      <div className={styles.empty_state}>
        <EmptyIcon sideLength="32" />
        <h2>{isHolding ? "還沒有持股" : "還沒有關注的股票"}</h2>
        <p>
          {isHolding
            ? "新增第一筆交易紀錄後，這裡會自動整理你的庫存、成本與年化報酬率。"
            : "到個股詳情頁點選愛心，就能把常看的股票集中在這裡追蹤。"}
        </p>
        <div>
          <button
            className={styles.primary_action}
            type="button"
            onClick={() =>
              navigate(
                `${Env.frontendRootPath}${isHolding ? "records/trade/new" : "search"}`,
              )
            }
          >
            {isHolding ? "新增交易紀錄" : "搜尋股票"}
          </button>
          <button
            className={styles.secondary_action}
            type="button"
            onClick={() =>
              isHolding
                ? navigate(`${Env.frontendRootPath}records`)
                : handleSubpageChange("holding")
            }
          >
            {isHolding ? "查看交易紀錄" : "查看持股"}
          </button>
        </div>
      </div>
    );
  };

  const renderNoSearchResults = (): React.ReactNode => {
    return (
      <div className={styles.empty_state}>
        <Icons.IconMagnifier sideLength="32" />
        <h2>找不到符合的股票</h2>
        <p>請確認證券代號或名稱是否正確，或清除搜尋條件。</p>
        <button className={styles.primary_action} type="button" onClick={clearSearch}>
          清除搜尋
        </button>
      </div>
    );
  };

  const renderSkeletonCards = (activeTab: MarketTab): React.ReactNode => {
    if (isNarrowLayout) {
      return Array.from({ length: 6 }).map((_, index) => (
        <div
          key={index}
          className={`${styles.mobile_stock_row} ${styles.skeleton_row}`}
        >
          <div className={styles.mobile_row_line1}>
            <Skeleton width="40%" height={16} />
            <Skeleton width="22%" height={16} />
          </div>
          <div className={styles.mobile_row_line2}>
            <Skeleton width="48%" height={14} />
            <Skeleton width="30%" height={14} />
          </div>
        </div>
      ));
    }
    return Array.from({ length: 6 }).map((_, index) => (
      <div
        key={index}
        className={`${styles.skeleton_card} ${
          activeTab === "holding" ? styles.holding_skeleton : styles.favorite_skeleton
        }`}
      >
        <Skeleton width="54%" height={14} />
        <Skeleton width="82%" height={14} />
        <Skeleton width="36%" height={14} />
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
        <button
          aria-label="重新整理關注的股票價格"
          type="button"
          onClick={fetchFavoriteStockInfo}
        >
          ↻
        </button>
      </div>
    );
  };

  const getMarketSidsContext = (activeTab: MarketTab) => {
    return {
      tab: activeTab,
      searchText: marketSearchText,
      sortKey: marketSortKey,
      stockWarehouse: stockWarehouse,
      favorites: favorites,
      sidStockInfoMap: sidStockInfoMap,
      sidTradeRecordsMap: sidTradeRecordsMap,
      cashDividendRecords: cashDividendRecords,
    };
  };

  const getVisibleSids = (activeTab: MarketTab): string[] => {
    return getVisibleMarketSids(getMarketSidsContext(activeTab));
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

  const handleSortChange = (event: React.ChangeEvent<HTMLSelectElement>): void => {
    dispatch(changeMarketSortKey(event.target.value as MarketSortKey));
  };

  const getFallbackStockName = (sid: string): string => {
    return getStockName(sid, sidStockInfoMap, sidTradeRecordsMap);
  };

  const getHoldingXirr = (sid: string, stockInfo: StockInfo | undefined): number => {
    return getStockXirr(
      sid,
      stockInfo,
      stockWarehouse,
      sidTradeRecordsMap,
      cashDividendRecords,
    );
  };

  const getNearestPlanText = (
    sid: string,
    stockInfo: StockInfo | undefined,
  ): string | null => {
    if (!stockInfo?.close) return null;
    const plans = tradePlans.filter((plan) => plan.sid === sid);
    if (plans.length === 0) return null;
    const nearestPlan = plans
      .map((plan) => ({
        plan,
        distance: Math.abs((plan.target_price - stockInfo.close) / stockInfo.close),
      }))
      .sort((left, right) => left.distance - right.distance)[0];
    if (nearestPlan.distance > planDistanceThreshold) return null;
    const planType = nearestPlan.plan.plan_type === "buy" ? "買進價" : "賣出價";
    return `距${planType} ${(nearestPlan.distance * 100).toFixed(1)}%`;
  };

  const getSubtitle = (activeTab: MarketTab): string => {
    return activeTab === "holding"
      ? "追蹤你的持股現況、年化報酬率與最新價格。"
      : "觀察你關注的股票，等待適合的進場時機。";
  };

  const getTitle = (activeTab: MarketTab): string => {
    return activeTab === "holding" ? "持股" : "關注";
  };

  const getAccessibleChangeText = (stockInfo: StockInfo | undefined): string => {
    if (!stockInfo || stockInfo.close <= 0) return "還沒有價格";
    if (stockInfo.fluct_price === 0) return "今日持平";
    const direction = stockInfo.fluct_price > 0 ? "上漲" : "下跌";
    const percent = getAbsoluteFluctPercent(stockInfo);
    return `${direction} ${Math.abs(stockInfo.fluct_price).toFixed(2)}，${(
      percent * 100
    ).toFixed(2)}%`;
  };

  const getHoldingAccessibleLabel = (
    sid: string,
    stockInfo: StockInfo | undefined,
  ): string => {
    const inventoryCosts = stockWarehouse[sid] ?? [];
    const inventory = inventoryCosts.length;
    const averageCost = inventory > 0 ? (sidCashInvestedMap[sid] ?? 0) / inventory : 0;
    const xirr = getHoldingXirr(sid, stockInfo);
    const priceText = stockInfo?.close
      ? `目前價格 ${stockInfo.close.toLocaleString()}`
      : "尚未取得價格";
    const planText = getNearestPlanText(sid, stockInfo);
    return `${getFallbackStockName(sid)} ${sid}，${priceText}，${getAccessibleChangeText(
      stockInfo,
    )}，庫存 ${formatHeldShares(inventory)}，平均成本 ${averageCost.toFixed(
      2,
    )}，年化報酬率 ${formatPercent(xirr)}，${getVolumeText(
      stockInfo,
    )}${planText ? `，${planText}` : ""}，${stockInfo ? "可查看詳情" : "尚未取得價格"}`;
  };

  const getFavoriteAccessibleLabel = (
    sid: string,
    stockInfo: StockInfo | undefined,
  ): string => {
    const priceText = stockInfo?.close
      ? `目前價格 ${stockInfo.close.toLocaleString()}`
      : "尚未取得價格";
    const volumeText = stockInfo?.quantity
      ? getVolumeText(stockInfo)
      : "尚未取得成交量";
    const planText = getNearestPlanText(sid, stockInfo);
    return `${getFallbackStockName(sid)} ${sid}，${priceText}，${getAccessibleChangeText(
      stockInfo,
    )}，${volumeText}${planText ? `，${planText}` : ""}`;
  };

  const formatPercent = (value: number): string => {
    if (!Number.isFinite(value)) return "-";
    return `${formatSignedRate(value)}%`;
  };

  const formatVolume = (quantity: number): string => {
    const lots = quantity >= 1000 ? quantity / 1000 : quantity;
    if (lots >= 10000) {
      return `${(lots / 10000).toFixed(1)} 萬張`;
    }
    return `${Math.round(lots).toLocaleString()} 張`;
  };

  const getVolumeText = (stockInfo: StockInfo | undefined): string => {
    return stockInfo?.quantity
      ? `成交量 ${formatVolume(stockInfo.quantity)}`
      : "成交量 --";
  };

  const navigateToDetail = (activeTab: MarketTab, sid: string): void => {
    navigate(`${Env.frontendRootPath}market/${activeTab}/${sid}`);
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

  const activeTab = marketPageSubpageName;
  const allSids = getAllMarketSids(activeTab, stockWarehouse, favorites);
  const visibleSids = getVisibleSids(activeTab);
  const isLive =
    isInTradingSession &&
    allSids.length > 0 &&
    (activeTab === "holding" ? holdingPriceStatus : favoritePriceStatus) === "ready";
  const isLoading =
    (activeTab === "holding" && isWaitingTradeRecords) ||
    (activeTab === "favorites" &&
      isRefreshingFavorites &&
      allSids.length > 0 &&
      visibleSids.every((sid) => !(sid in sidStockInfoMap)));

  return (
    <div
      className={styles.main}
      data-scroll-view-key={JSON.stringify([
        activeTab,
        marketSearchText.trim().toLowerCase(),
      ])}
    >
      <section className={styles.summary_panel}>
        <div className={styles.summary_copy}>
          <div className={styles.summary_title}>
            <h1>{getTitle(activeTab)}</h1>
            {isLive && <LiveIndicator subject="價格" />}
          </div>
          <p>{getSubtitle(activeTab)}</p>
        </div>
        <div className={styles.metrics}>{renderMetrics(activeTab)}</div>
      </section>

      <section className={styles.control_bar} aria-label="市場控制列">
        <div className={styles.segmented_wrapper}>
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
        </div>
        <div className={styles.search_sort_row}>
          <div className={styles.search_box}>
            <SearchKeywordInput
              aria-label="搜尋股票"
              placeholder="輸入證券代號或名稱"
              keyword={marketSearchText}
              onChange={(keyword) => dispatch(changeMarketSearchText(keyword))}
            />
          </div>
          {renderUpdateFailure()}
          <div className={styles.sort_menu}>
            <select
              aria-label="排序股票"
              value={marketSortKey}
              onChange={handleSortChange}
            >
              {(Object.keys(sortLabels) as MarketSortKey[]).map((sortKey) => (
                <option key={sortKey} value={sortKey}>
                  {sortLabels[sortKey]}
                </option>
              ))}
            </select>
            <span className={styles.sort_label}>{shortSortLabels[marketSortKey]}</span>
          </div>
        </div>
      </section>

      <section className={styles.stock_list} aria-live="polite">
        {isLoading
          ? renderSkeletonCards(activeTab)
          : renderStockList(activeTab, allSids, visibleSids)}
      </section>
      <SpeedDial />
    </div>
  );
}

export default memo(Market);
