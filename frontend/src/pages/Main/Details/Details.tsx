import { createSelector } from "@reduxjs/toolkit";
import React, { memo, useLayoutEffect, useMemo, useRef } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";

import {
  BottomSheet,
  Button,
  DollarSign,
  HistoricalPriceLineChart,
  InventoryHistogram,
  Modal,
  PageHeader,
  PercentSign,
  RoundButton,
  SegmentedControl,
  Skeleton,
  SkeletonOverlay,
  SpeedDial,
  StockIntradayLineChart,
  StockMemoEditor,
  TradeRecordEditor,
} from "../../../components";
import { formatMoney } from "../../../components/moneyFormat";
import { formatSignedRate, roundRate } from "../../../components/rateFormat";
import RippleButton from "../../../components/Ripple/RippleButton";
import RippleLink from "../../../components/Ripple/RippleLink";
import type { SegmentedControlOption } from "../../../components/SegmentedControl/SegmentedControl";
import {
  buildStockIntradayChartData,
  hasStockIntradayPlottedData,
} from "../../../components/StockIntradayLineChart/stockIntradayChartData";
import {
  formatPerShareAmount,
  formatStockChange,
  formatTrimmedStockPrice,
} from "../../../components/stockPriceFormat";
import * as Icons from "../../../icons";
import { useAppDispatch, useAppSelector } from "../../../redux/hooks";
import { fetchAllCashDividendRecords } from "../../../redux/slices/CashDividendRecordSlice";
import {
  changeStockDetailChartMode,
  type StockDetailChartMode,
} from "../../../redux/slices/MainPageSlice";
import {
  addToFavorites,
  fakeAddToFavorites,
  fakeRemoveFromFavorites,
  fetchCompanyInfo,
  removeFromFavorites,
} from "../../../redux/slices/MemoSlice";
import {
  fetchSingleStockHistoricalPrices,
  fetchSingleStockInfo,
  fetchSingleStockIntradayPrices,
} from "../../../redux/slices/StockInfoSlice";
import { pushToast } from "../../../redux/slices/ToastSlice";
import { fetchAllTradePlans } from "../../../redux/slices/TradePlanSlice";
import { fetchAllTradeRecords } from "../../../redux/slices/TradeRecordSlice";
import type { RootState } from "../../../redux/store";
import { store } from "../../../redux/store";
import { COLORS } from "../../../styles/tokens";
import type { MarketTab, MaterialFact } from "../../../types";
import { formatDateWithWeekday, getTodayDateString } from "../../../utils/date";
import Env from "../../../utils/env";
import {
  calculateMarketValue,
  getClose,
  makeStockPriceHistory,
  makeVisibleMarketSids,
} from "../../../utils/market";
import {
  CAN_HOVER_QUERY,
  makeWidthAtLeastQuery,
  useIsNarrowLayout,
  useMediaQuery,
} from "../../../utils/mediaQuery";
import { useMarketRefreshAfterRestore } from "../../../utils/network";
import { splitHeldShares } from "../../../utils/recordEditor";
import { navigateBack } from "../../../utils/router";
import { DRAG_MIN_DISTANCE } from "../../../utils/touch";
import { useLatestRef } from "../../../utils/useLatestRef";
import { useMergedState } from "../../../utils/useMergedState";
import Util from "../../../utils/util";
import { formatVolumeLots } from "../Market/marketRow";
import styles from "./Details.module.scss";

const CHART_MODE_TO_DAYS: Record<Exclude<StockDetailChartMode, "intraday">, number> = {
  "1M": 30,
  "1Q": 91,
  "1Y": 365,
};

// The chips abbreviate the range, so the text beside them spells it out. Month words
// read naturally where a day count such as 91 would not, and the windows above are
// within a day or two of them.
const CHART_MODE_TO_RANGE_NAME: Record<
  Exclude<StockDetailChartMode, "intraday">,
  string
> = { "1M": "最近一個月", "1Q": "最近三個月", "1Y": "最近一年" };

const CHART_MODE_OPTIONS: SegmentedControlOption[] = [
  { label: "今日", value: "intraday" },
  { label: "1M", value: "1M", ariaLabel: "1M，最近一個月" },
  { label: "1Q", value: "1Q", ariaLabel: "1Q，最近三個月" },
  { label: "1Y", value: "1Y", ariaLabel: "1Y，最近一年" },
];

const selectNavigableSids = createSelector(
  [
    (_state: RootState, tab: MarketTab) => tab,
    (_state: RootState, _tab: MarketTab, searchText: string) => searchText,
    (state: RootState, tab: MarketTab) => state.mainPage.marketTabToSort[tab],
    (state: RootState) => state.tradeRecord.stockWarehouse,
    (state: RootState) => state.memo.favorites,
    (state: RootState) => state.stockInfo.sidStockInfoMap,
    (state: RootState) => state.tradeRecord.sidTradeRecordsMap,
    (state: RootState) => state.cashDividend.cashDividendRecords,
    (_state: RootState, _tab: MarketTab, _searchText: string, xirrDate?: string) =>
      xirrDate,
  ],
  (
    tab,
    searchText,
    sort,
    stockWarehouse,
    favorites,
    sidStockInfoMap,
    sidTradeRecordsMap,
    cashDividendRecords,
  ) =>
    makeVisibleMarketSids({
      tab,
      searchText,
      sort,
      stockWarehouse,
      favorites,
      sidStockInfoMap,
      sidTradeRecordsMap,
      cashDividendRecords,
    }),
  { memoizeOptions: { maxSize: 2 } },
);

const NO_SIDS: string[] = [];

/**
 * The market tab's list that the user steps through (STOCK-R16): the searched list, or
 * the whole list when the searched one has left out the current stock. The selector
 * memoizes both, so the same list comes back until the tab's data changes.
 */
function getNavigableSids(
  rootState: RootState,
  stockListTab: MarketTab | null,
  sid: string,
): string[] {
  if (!stockListTab) return NO_SIDS;
  const { marketSearchText, marketTabToSort } = rootState.mainPage;
  const xirrDate =
    marketTabToSort[stockListTab].key === "xirr"
      ? new Date().toDateString()
      : undefined;
  const sids = selectNavigableSids(rootState, stockListTab, marketSearchText, xirrDate);
  if (sids.includes(sid) || !marketSearchText.trim()) return sids;
  return selectNavigableSids(rootState, stockListTab, "", xirrDate);
}

interface DetailsState {
  activeModalName: "updateOrCreateNote" | "createTradeRecord" | null;
  inventoryHistogram: React.ReactElement | null;
  switchDirection: SwitchDirection | null;
  activeMaterialFact: MaterialFact | null;

  // STOCK-R10: whether the company block lists every material fact, not only the
  // newest three.
  areAllMaterialFactsShown: boolean;
  didStockInfoFail: boolean;
}

const INITIAL_STATE: DetailsState = {
  activeModalName: null,
  inventoryHistogram: null,
  switchDirection: null,
  activeMaterialFact: null,
  areAllMaterialFactsShown: false,
  didStockInfoFail: false,
};

type SwitchDirection = "prev" | "next";

type Swipe = {
  startX: number;
  startY: number;
  axis: "horizontal" | "vertical" | null;
  direction: SwitchDirection | null;
};

/** Whether the data a block depends on is still loading, has loaded, or failed to. */
type LoadStatus = "loading" | "ready" | "failed";

const SWITCHING_THRESHOLD = 85;

const RECENT_MATERIAL_FACT_COUNT = 3;

function makeSwipe(startX: number, startY: number): Swipe {
  return { startX, startY, axis: null, direction: null };
}

// STOCK-R6: the summary waits for both the trade records and the cash dividend
// records. A record list that has loaded once stays shown when a later request fails.
function selectRecordsStatus(rootState: RootState): LoadStatus {
  const { tradeRecord, cashDividend } = rootState;
  if (tradeRecord.hasLoaded && cashDividend.hasLoaded) return "ready";
  if (
    (!tradeRecord.hasLoaded && tradeRecord.didLoadFail) ||
    (!cashDividend.hasLoaded && cashDividend.didLoadFail)
  ) {
    return "failed";
  }
  return "loading";
}

function selectTradePlansStatus(rootState: RootState): LoadStatus {
  const { tradePlan } = rootState;
  if (tradePlan.hasLoaded) return "ready";
  return tradePlan.didLoadFail ? "failed" : "loading";
}

const pad = (value: number): string => String(value).padStart(2, "0");

/** A material fact's date as 2026/11/26, the way the page writes its other dates. */
function formatMaterialFactDate(dateTime: string): string {
  const date = new Date(Date.parse(dateTime));
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())}`;
}

/** A material fact's publish time as 2026/11/26 14:30:00. */
function formatMaterialFactDateTime(dateTime: string): string {
  const date = new Date(Date.parse(dateTime));
  return `${formatMaterialFactDate(dateTime)} ${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}:${pad(date.getSeconds())}`;
}

function Details() {
  const params = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const isNarrowLayout = useIsNarrowLayout();
  const canHover = useMediaQuery(CAN_HOVER_QUERY);
  const sid = params.sid ?? "";
  const [, , routeTab, routeSid] = location.pathname.split("/");
  const stockListTab: MarketTab | null =
    routeSid && (routeTab === "holding" || routeTab === "favorites") ? routeTab : null;
  const navigableSids = useAppSelector((rootState) =>
    getNavigableSids(rootState, stockListTab, sid),
  );
  const stockIndex = navigableSids.indexOf(sid);
  const previousStockSid = stockIndex >= 0 ? navigableSids[stockIndex - 1] : undefined;
  const nextStockSid = stockIndex >= 0 ? navigableSids[stockIndex + 1] : undefined;
  const stockInfo = useAppSelector(
    (rootState) => rootState.stockInfo.sidStockInfoMap[sid],
  );
  const intradayPrices = useAppSelector(
    (rootState) => rootState.stockInfo.sidIntradayPricesMap[sid],
  );
  const historicalPrices = useAppSelector(
    (rootState) => rootState.stockInfo.sidHistoricalPricesMap[sid],
  );
  const intradayPricesStatus = useAppSelector(
    (rootState) => rootState.stockInfo.sidIntradayPricesStatusMap[sid],
  );
  const historicalPricesStatus = useAppSelector(
    (rootState) => rootState.stockInfo.sidHistoricalPricesStatusMap[sid],
  );
  const inventory = useAppSelector(
    (rootState) => rootState.tradeRecord.stockWarehouse[sid],
  );
  const tradeRecords = useAppSelector(
    (rootState) => rootState.tradeRecord.sidTradeRecordsMap[sid],
  );
  const cashInvested = useAppSelector(
    (rootState) => rootState.tradeRecord.sidCashInvestedMap[sid],
  );
  const realizedGain = useAppSelector(
    (rootState) => rootState.tradeRecord.sidGainMap[sid],
  );
  const isWaitingTradeRecord = useAppSelector(
    (rootState) => rootState.tradeRecord.isWaiting,
  );
  const recordsStatus = useAppSelector(selectRecordsStatus);
  const tradePlansStatus = useAppSelector(selectTradePlansStatus);
  const didTradeRecordsFail = useAppSelector(
    (rootState) =>
      !rootState.tradeRecord.hasLoaded && rootState.tradeRecord.didLoadFail,
  );
  const didCashDividendsFail = useAppSelector(
    (rootState) =>
      !rootState.cashDividend.hasLoaded && rootState.cashDividend.didLoadFail,
  );
  const accountId = useAppSelector((rootState) => rootState.account.id);
  const cashDividendRecords = useAppSelector(
    (rootState) => rootState.cashDividend.cashDividendRecords,
  );
  const sidTotalCashDividendMap = useAppSelector(
    (rootState) => rootState.cashDividend.sidTotalCashDividendMap,
  );
  const companyInfo = useAppSelector(
    (rootState) => rootState.memo.sidCompanyInfoMap[sid],
  );
  const companyInfoRequestStatus = useAppSelector(
    (rootState) => rootState.memo.sidCompanyInfoStatusMap[sid],
  );
  const favorites = useAppSelector((rootState) => rootState.memo.favorites);
  const tradePlans = useAppSelector((rootState) => rootState.tradePlan.tradePlans);
  const subscription = useAppSelector((rootState) => rootState.account.subscription);
  const stockDetailChartMode = useAppSelector(
    (rootState) => rootState.mainPage.stockDetailChartMode,
  );
  // Derived from the store on every render, so a stock opened or switched to while
  // its price is already known never shows a market value of 0 in the meantime.
  const marketValue = useMemo(
    () => calculateMarketValue(stockInfo, inventory || []),
    [stockInfo, inventory],
  );
  const xirr = useMemo(
    () =>
      Util.calculateXIRR(
        tradeRecords ?? [],
        [],
        cashDividendRecords.filter((record) => record.sid === sid),
        marketValue,
      ),
    [tradeRecords, cashDividendRecords, sid, marketValue],
  );
  const stockPriceHistory = useMemo(
    () =>
      stockDetailChartMode === "intraday"
        ? null
        : makeStockPriceHistory(
            historicalPrices?.daily,
            CHART_MODE_TO_DAYS[stockDetailChartMode],
            getTodayDateString(),
          ),
    [historicalPrices, stockDetailChartMode],
  );
  const isWaitingIntradayPrices = intradayPricesStatus === "loading";
  const isWaitingHistoricalPrices = historicalPricesStatus === "loading";
  const intradayChartData = useMemo(
    () => intradayPrices && buildStockIntradayChartData(intradayPrices),
    [intradayPrices],
  );
  const dispatch = useAppDispatch();
  const [state, setState, runAfterCommitCallbacks] =
    useMergedState<DetailsState>(INITIAL_STATE);
  const isTwoColumnLayout =
    useMediaQuery(makeWidthAtLeastQuery("2xl")) && !isNarrowLayout;
  const companyNameRef = useRef<HTMLHeadingElement>(null);
  const materialFactListRef = useRef<HTMLDivElement>(null);
  const priceChartRef = useRef<HTMLDivElement>(null);
  const inventoryHistogramRef = useRef<HTMLDivElement>(null);

  // STOCK-R16: a swipe that starts on a rendered ECharts chart, including the
  // placeholder drawn while closes load, never switches stocks, so the user can move
  // the tooltip. Empty states and the loading skeleton render no chart and still
  // switch.
  const isTouchFromChartRef = useRef(false);

  // The swipe's progress lives in a ref so that only a change of direction, which the
  // hint icons draw, renders the page again.
  const swipeRef = useRef<Swipe>(makeSwipe(0, 0));
  const fetchStockInfoTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Not the store's request status: MKT-R12 fetches the closes again on every stay.
  const historicalPricesFetchedSidRef = useRef<string | null>(null);
  const isUnmountedRef = useRef(false);

  const fetchChartPrices = (chartSid: string): void => {
    if (latestRenderRef.current.stockDetailChartMode === "intraday") {
      dispatch(fetchSingleStockIntradayPrices(chartSid));
      return;
    }
    if (historicalPricesFetchedSidRef.current === chartSid) return;
    void dispatch(
      fetchSingleStockHistoricalPrices({ sid: chartSid, frequency: "DAILY" }),
    ).then((action) => {
      if (
        fetchSingleStockHistoricalPrices.fulfilled.match(action) &&
        !isUnmountedRef.current &&
        chartSid === latestRenderRef.current.sid
      ) {
        historicalPricesFetchedSidRef.current = chartSid;
      }
    });
  };

  const startFetchStockInfoTimer = (timerSid: string): void => {
    if (fetchStockInfoTimerRef.current) {
      clearInterval(fetchStockInfoTimerRef.current);
      fetchStockInfoTimerRef.current = null;
    }
    fetchStockInfoTimerRef.current = setInterval(
      () => refreshStockInfo(timerSid),
      latestRenderRef.current.subscription.market_refresh_interval_seconds * 1000,
    );
  };

  const refreshStockInfo = (refreshedSid: string): void => {
    dispatch(fetchSingleStockInfo(refreshedSid))
      .unwrap()
      .then(() => {
        if (refreshedSid === latestRenderRef.current.sid)
          setState({ didStockInfoFail: false });
      })
      .catch(() => {
        if (refreshedSid === latestRenderRef.current.sid)
          setState({ didStockInfoFail: true });
      });
    fetchChartPrices(refreshedSid);
  };

  useMarketRefreshAfterRestore(() => {
    // Before the timer starts, the page is still loading the stock for the first time.
    if (!fetchStockInfoTimerRef.current) return;
    const { sid: currentSid } = latestRenderRef.current;
    refreshStockInfo(currentSid);
    startFetchStockInfoTimer(currentSid);
  });

  const loadStockDetail = async (loadedSid: string): Promise<void> => {
    const isStale = (): boolean =>
      isUnmountedRef.current || loadedSid !== latestRenderRef.current.sid;
    dispatch(fetchSingleStockInfo(loadedSid))
      .unwrap()
      .then(() => {
        if (isStale()) return;
        setState({ didStockInfoFail: false });
      })
      .catch(() => {
        if (!isStale()) setState({ didStockInfoFail: true });
      });
    latestRenderRef.current.fetchChartPrices(loadedSid);
    dispatch(fetchCompanyInfo(loadedSid));
    latestRenderRef.current.startFetchStockInfoTimer(loadedSid);

    const inventoryHistogramPrices =
      await calculateInventoryHistogramChartData(loadedSid);
    if (isStale()) return;
    setState({
      inventoryHistogram: <InventoryHistogram prices={inventoryHistogramPrices} />,
    });
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>): void => {
    // A second finger keeps the first finger's classification.
    if (e.touches.length === 1) {
      const chart =
        e.target instanceof Element ? e.target.closest(".echarts-for-react") : null;
      isTouchFromChartRef.current = [priceChartRef, inventoryHistogramRef].some(
        (chartRef) => chartRef.current?.contains(chart) ?? false,
      );
    }
    if (isTouchFromChartRef.current) return;
    const touch = e.touches[0];
    if (e.touches.length === 1)
      swipeRef.current = makeSwipe(touch.clientX, touch.clientY);
    else
      Object.assign(swipeRef.current, { startX: touch.clientX, startY: touch.clientY });
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>): void => {
    if (isTouchFromChartRef.current) return;
    const swipe = swipeRef.current;
    const touch = e.changedTouches[0];
    const diffX = touch.clientX - swipe.startX;
    if (swipe.axis === null) {
      if (Math.abs(touch.clientY - swipe.startY) > DRAG_MIN_DISTANCE) {
        swipe.axis = "vertical";
      } else if (Math.abs(diffX) > DRAG_MIN_DISTANCE) swipe.axis = "horizontal";
      return;
    }
    if (swipe.axis === "vertical") return;

    let direction: SwitchDirection | null = null;
    if (diffX <= -SWITCHING_THRESHOLD) direction = "next";
    else if (diffX >= SWITCHING_THRESHOLD) direction = "prev";
    if (direction === swipe.direction) return;
    swipe.direction = direction;
    setState({ switchDirection: direction });
  };

  const switchToStock = (targetSid: string | undefined): void => {
    if (!targetSid) return;
    const path = location.pathname
      .replace(/\/+$/, "")
      .replace(/\/[^/]+$/, `/${targetSid}`);
    navigate(path, { replace: true });
  };

  const endSwipe = (): SwitchDirection | null => {
    const { direction } = swipeRef.current;
    swipeRef.current = makeSwipe(0, 0);
    if (direction) setState({ switchDirection: null });
    return direction;
  };

  const handleTouchEnd = (): void => {
    if (isTouchFromChartRef.current) return;
    const direction = endSwipe();
    if (direction === "next") switchToStock(nextStockSid);
    else if (direction === "prev") switchToStock(previousStockSid);
  };

  const swipeHandlers = stockListTab
    ? {
        onTouchStartCapture: handleTouchStart,
        onTouchMoveCapture: handleTouchMove,
        onTouchEndCapture: handleTouchEnd,
        onTouchCancelCapture: endSwipe,
      }
    : {};

  // Timers and request callbacks, which are set up once, act on the props and state of
  // the latest render.
  const latestRenderRef = useLatestRef({
    sid,
    stockInfo,
    inventory,
    tradeRecords,
    cashDividendRecords,
    stockDetailChartMode,
    subscription,
    state,
    fetchChartPrices,
    startFetchStockInfoTimer,
    loadStockDetail,
  });

  useLayoutEffect(() => {
    // Fast Refresh and StrictMode run the cleanup below and then this effect again on
    // the same component, so the flag has to be cleared here as well.
    isUnmountedRef.current = false;
    const latest = latestRenderRef.current;
    void latest.loadStockDetail(latest.sid);
    return () => {
      isUnmountedRef.current = true;
      if (fetchStockInfoTimerRef.current) {
        clearInterval(fetchStockInfoTimerRef.current);
        fetchStockInfoTimerRef.current = null;
      }
    };
  }, [latestRenderRef]);

  const lastCommitRef = useRef({
    sid,
    isWaitingTradeRecord,
    tradeRecords,
    stockDetailChartMode,
  });
  useLayoutEffect(() => {
    const previous = lastCommitRef.current;
    lastCommitRef.current = {
      sid,
      isWaitingTradeRecord,
      tradeRecords,
      stockDetailChartMode,
    };

    if (
      previous.isWaitingTradeRecord !== isWaitingTradeRecord ||
      previous.tradeRecords !== tradeRecords
    ) {
      const updateInventoryHistogram = async (): Promise<void> => {
        const prices = await calculateInventoryHistogramChartData(sid);
        setState({ inventoryHistogram: <InventoryHistogram prices={prices} /> });
      };
      void updateInventoryHistogram();
    }
    if (previous.sid !== sid) {
      if (fetchStockInfoTimerRef.current) {
        clearInterval(fetchStockInfoTimerRef.current);
        fetchStockInfoTimerRef.current = null;
      }
      historicalPricesFetchedSidRef.current = null;
      setState(
        {
          activeMaterialFact: null,
          areAllMaterialFactsShown: false,
          didStockInfoFail: false,
          inventoryHistogram: null,
        },
        () => {
          const latest = latestRenderRef.current;
          void latest.loadStockDetail(latest.sid);
        },
      );
      return;
    }
    if (previous.stockDetailChartMode !== stockDetailChartMode) fetchChartPrices(sid);
  });

  // A class component runs its setState callbacks after componentDidUpdate, so this
  // effect comes after the ones above.
  useLayoutEffect(runAfterCommitCallbacks);

  const hasInventory = Boolean(inventory?.length);
  const fluctPrice = stockInfo?.fluct_price || 0;
  const fluctPriceClass = `${styles.price_fluctuation} ${styles[getTone(fluctPrice)]}`;
  const fluctPriceString = formatStockChange(
    fluctPrice,
    (stockInfo?.close ?? 0) - fluctPrice,
  );
  const tradeVolumeText = formatVolumeLots(stockInfo?.quantity ?? 0);
  const inventoryLength = inventory?.length ?? 0;
  const shownCashInvested = Math.round(cashInvested ?? 0);
  const averageCostText: React.ReactNode =
    !hasInventory || inventoryLength === 0 ? (
      "--"
    ) : (
      <>
        <DollarSign />
        {formatPerShareAmount((cashInvested ?? 0) / inventoryLength)}
      </>
    );
  // The colors follow the shown, rounded values, so a value shown as 0 stays neutral.
  const shownGain = Math.round(
    (realizedGain ?? 0) + (sidTotalCashDividendMap[sid] || 0),
  );
  const shownXirr = roundRate(xirr);
  const heldShares = splitHeldShares(inventoryLength);
  const summaryRows: { label: string; value: React.ReactNode; tone?: Tone }[] = [
    {
      label: "市值",
      value: (
        <>
          <DollarSign />
          {Math.round(marketValue).toLocaleString()}
        </>
      ),
    },
    {
      label: "現金投入",
      value: (
        <>
          <DollarSign />
          {shownCashInvested.toLocaleString()}
        </>
      ),
    },
    {
      label: "庫存",
      value: (
        <>
          {heldShares.value}
          <span className={styles.summary_unit}>{heldShares.unit}</span>
        </>
      ),
    },
    { label: "平均成本", value: averageCostText },
    {
      label: "實現損益",
      value: formatMoney(shownGain, { signed: true }),
      tone: getTone(shownGain),
    },
    {
      label: "年化報酬率",
      value: (
        <>
          {formatSignedRate(shownXirr)}
          <PercentSign />
        </>
      ),
      tone: getTone(shownXirr),
    },
  ];

  // STOCK-R6: the unrealized gain of a holding, "--" until the stock has a price.
  const close = getClose(stockInfo);
  const unrealizedGain = close === null ? null : marketValue - (cashInvested ?? 0);
  const shownUnrealizedGain =
    unrealizedGain === null ? null : Math.round(unrealizedGain);
  const unrealizedRate =
    unrealizedGain === null || !cashInvested
      ? null
      : roundRate(unrealizedGain / cashInvested);

  const tradeRecordCount = (tradeRecords ?? []).length;
  const cashDividendRecordCount = cashDividendRecords.filter(
    (record) => record.sid === sid,
  ).length;
  const recordCount = tradeRecordCount + cashDividendRecordCount;
  const hasAnyRecord = recordCount > 0;
  const tradePlanCount = tradePlans.filter((plan) => plan.sid === sid).length;

  // STOCK-R9: cached company data counts as loaded; a stock the backend has no data
  // for has loaded too, with nothing to list.
  const companyStatus: LoadStatus =
    companyInfo || companyInfoRequestStatus === "succeeded"
      ? "ready"
      : companyInfoRequestStatus === "failed"
        ? "failed"
        : "loading";
  const sortedMaterialFacts: MaterialFact[] = [
    ...(companyInfo?.material_facts || []),
  ].sort((a, b) => Date.parse(b.date_time) - Date.parse(a.date_time));
  const shownMaterialFacts = state.areAllMaterialFactsShown
    ? sortedMaterialFacts
    : sortedMaterialFacts.slice(0, RECENT_MATERIAL_FACT_COUNT);
  const note = companyInfo?.note ?? "";

  const historicalChartDateCount = stockPriceHistory?.dates.length ?? 0;
  const showHistoricalPriceEmptyState =
    historicalPricesStatus === "ready" && historicalChartDateCount === 0;
  const showIntradayEmptyState =
    !isWaitingIntradayPrices &&
    (intradayPrices === undefined || !hasStockIntradayPlottedData(intradayPrices));
  const showChartLoadingState =
    stockDetailChartMode === "intraday"
      ? isWaitingIntradayPrices &&
        (intradayPrices === undefined || !hasStockIntradayPlottedData(intradayPrices))
      : isWaitingHistoricalPrices && historicalChartDateCount === 0;
  const quoteDate = stockInfo?.date ? formatDateWithWeekday(stockInfo.date) : null;
  const isFavorite = favorites.includes(sid);
  const hasStockSwitch = Boolean(stockListTab) && (!isNarrowLayout || canHover);

  const handleChartModeChange = (value: string): void => {
    dispatch(changeStockDetailChartMode(value as StockDetailChartMode));
  };
  const goBack = (): void => {
    navigateBack({ location, navigate }, `${Env.frontendRootPath}market`);
  };
  const changeFavStatus = (): void => {
    if (isFavorite) {
      dispatch(fakeRemoveFromFavorites(sid));
      dispatch(removeFromFavorites(sid))
        .unwrap()
        .catch(() => {
          dispatch(fakeAddToFavorites(sid));
          dispatch(pushToast({ type: "error", text: "關注更新失敗，請稍後再試。" }));
        });
    } else {
      dispatch(fakeAddToFavorites(sid));
      dispatch(addToFavorites(sid))
        .unwrap()
        .catch(() => {
          dispatch(fakeRemoveFromFavorites(sid));
          dispatch(pushToast({ type: "error", text: "關注更新失敗，請稍後再試。" }));
        });
    }
  };
  // REC-R11: the narrow layout opens the editor as a page, the wide one as a modal.
  const createTradeRecord = (): void => {
    if (isNarrowLayout) {
      navigate(
        `${Env.frontendRootPath}records/trade/new?sid=${encodeURIComponent(sid)}`,
      );
      return;
    }
    setState({ activeModalName: "createTradeRecord" });
  };
  const retryRecords = (): void => {
    if (didTradeRecordsFail && accountId)
      void dispatch(fetchAllTradeRecords(accountId));
    if (didCashDividendsFail) void dispatch(fetchAllCashDividendRecords());
  };
  const retryTradePlans = (): void => {
    void dispatch(fetchAllTradePlans());
  };
  const retryCompanyInfo = (): void => {
    void dispatch(fetchCompanyInfo(sid));
  };
  const closeMaterialFact = (): void => setState({ activeMaterialFact: null });

  const renderLoadError = (text: string, onRetry: () => void): React.ReactNode => (
    <div className={styles.load_error} role="status">
      <span>{text}</span>
      <button type="button" className={styles.text_button} onClick={onRetry}>
        重試
      </button>
    </div>
  );

  const rangeCaption: React.ReactNode = (() => {
    if (stockDetailChartMode === "intraday") return <span>今日走勢</span>;
    // STOCK-R5: the change from the chart's first point to its last one.
    if (!stockPriceHistory || historicalChartDateCount === 0) return null;
    const { values } = stockPriceHistory;
    const first = values[0];
    const change = Math.round((values[values.length - 1] - first) * 100) / 100;
    return (
      <>
        <span>{CHART_MODE_TO_RANGE_NAME[stockDetailChartMode]}</span>
        <span className={`${styles.price_fluctuation} ${styles[getTone(change)]}`}>
          {formatStockChange(change, first)}
        </span>
      </>
    );
  })();
  const chartControls = (
    <div className={styles.chart_controls}>
      <SegmentedControl
        label="走勢區間"
        variant="subtle"
        options={CHART_MODE_OPTIONS}
        value={stockDetailChartMode}
        onChange={handleChartModeChange}
      />
    </div>
  );

  const heroSection = (
    <section
      key="hero"
      className={`${styles.block} ${styles.hero_block}`}
      aria-labelledby="stockDetailsCompanyName"
    >
      <div className={styles.stock_info}>
        <div className={styles.stock_heading}>
          <h1
            ref={companyNameRef}
            id="stockDetailsCompanyName"
            className={styles.company_name}
          >
            {stockInfo?.name || sid}
          </h1>
          <div className={styles.sid}>{sid}</div>
        </div>
        {stockInfo ? (
          <div className={styles.price}>
            <DollarSign />
            {formatTrimmedStockPrice(stockInfo.close)}
          </div>
        ) : (
          <Skeleton className={styles.price_skeleton} />
        )}
        <div className={styles.price_meta}>
          <span className={fluctPriceClass}>{fluctPriceString}</span>
          <span className={styles.trade_quantity}>成交 {tradeVolumeText} 張</span>
        </div>
        {quoteDate && (
          <div className={styles.quote_date}>
            行情日期 <time dateTime={stockInfo?.date}>{quoteDate}</time>
          </div>
        )}
      </div>
      <div className={styles.chart_caption}>{rangeCaption}</div>
      {!isNarrowLayout && chartControls}
      <div
        className={styles.historical_price_chart_container}
        ref={priceChartRef}
        aria-label={
          stockDetailChartMode === "intraday"
            ? "今日走勢"
            : `${CHART_MODE_TO_RANGE_NAME[stockDetailChartMode]}收盤價走勢`
        }
      >
        {showChartLoadingState && <SkeletonOverlay className={styles.chart_overlay} />}
        <div key={stockDetailChartMode} className={styles.chart_panel}>
          {stockDetailChartMode === "intraday" ? (
            showIntradayEmptyState ? (
              <div className={styles.empty_chart}>
                <div>盤中尚未有成交資料</div>
                <span>開盤後會顯示今日走勢。</span>
              </div>
            ) : (
              intradayChartData && (
                <StockIntradayLineChart
                  data={intradayChartData}
                  prevClosePrice={intradayPrices?.yesterday_price ?? 0}
                />
              )
            )
          ) : showHistoricalPriceEmptyState ? (
            <div className={styles.empty_chart}>
              <div>目前沒有歷史價格資料</div>
              <span>稍後更新後會顯示走勢圖。</span>
            </div>
          ) : (
            stockPriceHistory && (
              <HistoricalPriceLineChart
                dates={stockPriceHistory.dates}
                values={stockPriceHistory.values}
                previousValues={stockPriceHistory.previousValues}
                isWaiting={isWaitingHistoricalPrices}
              />
            )
          )}
        </div>
      </div>
      {isNarrowLayout && chartControls}
    </section>
  );

  const summaryContent: React.ReactNode = (() => {
    if (recordsStatus === "loading") {
      return <Skeleton className={styles.block_skeleton} />;
    }
    if (recordsStatus === "failed") {
      return renderLoadError("無法取得你的紀錄。", retryRecords);
    }
    if (!hasAnyRecord) {
      return (
        <div className={styles.summary_empty}>
          <span>你還沒有這檔股票的交易紀錄。</span>
          <Button variant="primary_fill" size="l" onClick={createTradeRecord}>
            新增交易紀錄
          </Button>
        </div>
      );
    }
    return (
      <>
        {hasInventory && (
          <div className={styles.summary_lead}>
            <div className={styles.summary_lead_label}>未實現損益</div>
            <div className={styles.summary_lead_value}>
              <span
                className={
                  shownUnrealizedGain === null
                    ? undefined
                    : styles[getTone(shownUnrealizedGain)]
                }
              >
                {shownUnrealizedGain === null
                  ? "--"
                  : formatMoney(shownUnrealizedGain, { signed: true })}
              </span>
              <span
                className={`${styles.summary_lead_rate} ${
                  unrealizedRate === null ? "" : styles[getTone(unrealizedRate)]
                }`}
              >
                {unrealizedRate === null
                  ? "--"
                  : `${formatSignedRate(unrealizedRate)}%`}
              </span>
            </div>
          </div>
        )}
        <div className={styles.investment_info}>
          {summaryRows.map((row) => (
            <div className={styles.summary_row} key={row.label}>
              <span className={styles.upper}>{row.label}</span>
              <span className={`${styles.lower} ${row.tone ? styles[row.tone] : ""}`}>
                {row.value}
              </span>
            </div>
          ))}
        </div>
      </>
    );
  })();
  const summarySection = (
    <section
      key="summary"
      className={`${styles.block} ${styles.summary_block}`}
      aria-labelledby="stockDetailsSummaryTitle"
    >
      <div className={styles.section_header}>
        <h2 id="stockDetailsSummaryTitle" className={styles.section_title}>
          投資摘要
        </h2>
      </div>
      {summaryContent}
    </section>
  );

  const inventorySection = hasInventory && (
    <section
      key="inventory"
      className={`${styles.block} ${styles.inventory_block}`}
      aria-labelledby="stockDetailsInventoryTitle"
    >
      <div className={styles.section_header}>
        <h2 id="stockDetailsInventoryTitle" className={styles.section_title}>
          庫存分佈
        </h2>
      </div>
      <div className={styles.inventory_histogram_container} ref={inventoryHistogramRef}>
        {state.inventoryHistogram}
      </div>
    </section>
  );

  const countSkeleton = <Skeleton className={styles.count_skeleton} />;
  const recordCountText: React.ReactNode =
    recordsStatus === "loading"
      ? countSkeleton
      : recordsStatus === "failed"
        ? "無法取得"
        : hasAnyRecord
          ? `${recordCount} 筆`
          : "尚無紀錄";
  const tradePlanCountText: React.ReactNode =
    tradePlansStatus === "loading"
      ? countSkeleton
      : tradePlansStatus === "failed"
        ? "無法取得"
        : tradePlanCount > 0
          ? `${tradePlanCount} 個`
          : "尚無計畫";
  const recordsSection = (
    <section
      key="records"
      className={`${styles.block} ${styles.action_block}`}
      aria-labelledby="stockDetailsRecordsTitle"
    >
      <div className={styles.section_header}>
        <h2 id="stockDetailsRecordsTitle" className={styles.section_title}>
          紀錄與計畫
        </h2>
      </div>
      <div className={styles.link_list}>
        <RippleLink
          to={`${Env.frontendRootPath}records?sid=${sid}`}
          className={styles.link_row}
        >
          <Icons.IconClockHistory sideLength="20" color={COLORS.textPrimary} />
          <span>歷史紀錄</span>
          <span className={styles.link_count}>{recordCountText}</span>
          <Icons.IconChevronRight sideLength="14" />
        </RippleLink>
        <RippleLink
          to={`${Env.frontendRootPath}plans?sid=${sid}`}
          className={styles.link_row}
        >
          <Icons.IconThumbtack sideLength="20" color={COLORS.textPrimary} />
          <span>買賣計畫</span>
          <span className={styles.link_count}>{tradePlanCountText}</span>
          <Icons.IconChevronRight sideLength="14" />
        </RippleLink>
      </div>
      {/* A failed record load offers its retry in the summary; the plans, which only
          this block shows, offer theirs here. */}
      {tradePlansStatus === "failed" &&
        renderLoadError("無法取得你的買賣計畫。", retryTradePlans)}
      {/* STOCK-R8: the narrow layout adds a record from the speed dial instead. */}
      {!isNarrowLayout && recordsStatus === "ready" && hasAnyRecord && (
        <Button
          variant="light"
          size="l"
          className={styles.add_record}
          onClick={createTradeRecord}
        >
          <Icons.IconPlus sideLength="14" />
          新增交易紀錄
        </Button>
      )}
    </section>
  );

  const noteContent: React.ReactNode =
    companyStatus === "loading" ? (
      <Skeleton className={styles.block_skeleton} />
    ) : companyStatus === "failed" ? (
      renderLoadError("無法取得筆記。", retryCompanyInfo)
    ) : note ? (
      <p className={styles.note_text}>{note}</p>
    ) : (
      <p className={styles.note_empty}>還沒有筆記，可以記下你的觀察或交易想法。</p>
    );
  const noteSection = (
    <section
      key="note"
      className={`${styles.block} ${styles.note_block}`}
      aria-labelledby="stockDetailsNoteTitle"
    >
      <div className={styles.section_header}>
        <h2 id="stockDetailsNoteTitle" className={styles.section_title}>
          筆記
        </h2>
        {/* STOCK-R14: editing waits for the company data, which holds the note. */}
        {companyStatus === "ready" && (
          <button
            type="button"
            className={styles.text_button}
            onClick={() => setState({ activeModalName: "updateOrCreateNote" })}
          >
            {note ? "編輯" : "寫筆記"}
          </button>
        )}
      </div>
      {noteContent}
    </section>
  );

  const companyContent: React.ReactNode =
    companyStatus === "loading" ? (
      <Skeleton className={styles.company_skeleton} />
    ) : companyStatus === "failed" ? (
      renderLoadError("無法取得公司資料。", retryCompanyInfo)
    ) : (
      <>
        <p className={styles.company_summary}>
          {companyInfo?.business || "目前沒有公司業務摘要。"}
        </p>
        {shownMaterialFacts.length > 0 ? (
          <div ref={materialFactListRef} className={styles.material_fact_list}>
            {shownMaterialFacts.map((materialFact, idx) => (
              <RippleButton
                className={styles.material_fact_row}
                key={`${materialFact.date_time}-${idx}`}
                onClick={() => setState({ activeMaterialFact: materialFact })}
              >
                <time dateTime={materialFact.date_time}>
                  {formatMaterialFactDate(materialFact.date_time)}
                </time>
                <span className={styles.material_fact_title}>{materialFact.title}</span>
                <Icons.IconChevronRight sideLength="14" />
              </RippleButton>
            ))}
          </div>
        ) : (
          <div className={styles.empty_company_message}>目前沒有重大消息</div>
        )}
        {!state.areAllMaterialFactsShown &&
          sortedMaterialFacts.length > RECENT_MATERIAL_FACT_COUNT && (
            <button
              type="button"
              className={`${styles.text_button} ${styles.show_all_facts}`}
              onClick={() =>
                // The button leaves with the click, so focus moves to the first fact it
                // revealed instead of falling back to the page.
                setState({ areAllMaterialFactsShown: true }, () => {
                  const firstRevealed =
                    materialFactListRef.current?.children[RECENT_MATERIAL_FACT_COUNT];
                  if (firstRevealed instanceof HTMLElement) firstRevealed.focus();
                })
              }
            >
              顯示全部 {sortedMaterialFacts.length} 則
            </button>
          )}
      </>
    );
  const companySection = (
    <section
      key="company"
      className={`${styles.block} ${styles.company_block}`}
      aria-labelledby="stockDetailsCompanyTitle"
    >
      <div className={styles.section_header}>
        <h2 id="stockDetailsCompanyTitle" className={styles.section_title}>
          公司與重大消息
        </h2>
      </div>
      {companyContent}
    </section>
  );

  const activeMaterialFact = state.activeMaterialFact;
  const materialFactContent = activeMaterialFact && (
    <div
      className={`${styles.material_fact_outer} ${isNarrowLayout ? styles.mobile : ""}`}
    >
      <div className={styles.title}>{activeMaterialFact.title}</div>
      <div className={styles.date_time}>
        {formatMaterialFactDateTime(activeMaterialFact.date_time)}
      </div>
      <div className={styles.description}>
        {activeMaterialFact.description.split("\n").map((line, idx) => (
          <div key={idx}>{line}</div>
        ))}
      </div>
    </div>
  );

  const activeModal: React.ReactNode = (() => {
    if (state.activeModalName === "updateOrCreateNote") {
      return (
        <StockMemoEditor
          sid={sid}
          defaultValue={note}
          hideModal={() => setState({ activeModalName: null })}
        />
      );
    }
    if (state.activeModalName === "createTradeRecord") {
      return (
        <TradeRecordEditor
          defaultSid={sid}
          hideModal={() => setState({ activeModalName: null })}
        />
      );
    }
    if (materialFactContent) {
      return isNarrowLayout ? (
        <BottomSheet onClickBackground={closeMaterialFact} canMaximize>
          {materialFactContent}
        </BottomSheet>
      ) : (
        <Modal
          title="重大消息"
          discardButtonProps={{
            // noFooter hides the button, so only onClick matters: the modal runs it
            // when it is closed.
            children: "",
            variant: "transparent",
            onClick: closeMaterialFact,
          }}
          layout="auto"
          noFooter
        >
          {materialFactContent}
        </Modal>
      );
    }
    return null;
  })();

  // The sections follow the layout in the DOM, not only on screen, so the keyboard
  // and screen readers meet them in the order the user sees.
  const sections = isTwoColumnLayout ? (
    <>
      <div className={styles.column}>
        {heroSection}
        {inventorySection}
        {companySection}
      </div>
      <div className={styles.column}>
        {summarySection}
        {recordsSection}
        {noteSection}
      </div>
    </>
  ) : (
    <>
      {heroSection}
      {summarySection}
      {inventorySection}
      {recordsSection}
      {noteSection}
      {companySection}
    </>
  );

  return (
    <>
      {activeModal}
      <PageHeader
        className={styles.page_header}
        title={stockInfo?.name || sid}
        titleAddon={stockInfo?.name && <span className={styles.header_sid}>{sid}</span>}
        backHint="返回"
        onBack={goBack}
        titleRevealTargetRef={companyNameRef}
        actions={
          <>
            {hasStockSwitch && (
              <div className={styles.stock_stepper}>
                <RoundButton
                  className={styles.stepper_button}
                  hint_text="上一檔"
                  disabled={!previousStockSid}
                  onClick={() => switchToStock(previousStockSid)}
                >
                  <Icons.IconChevronLeft sideLength="16" />
                </RoundButton>
                {stockIndex >= 0 && (
                  <span className={styles.stock_position}>
                    <span className={styles.visually_hidden}>
                      第 {stockIndex + 1} 檔，共 {navigableSids.length} 檔
                    </span>
                    <span aria-hidden="true">
                      {stockIndex + 1} / {navigableSids.length}
                    </span>
                  </span>
                )}
                <RoundButton
                  className={styles.stepper_button}
                  hint_text="下一檔"
                  disabled={!nextStockSid}
                  onClick={() => switchToStock(nextStockSid)}
                >
                  <Icons.IconChevronRight sideLength="16" centered />
                </RoundButton>
              </div>
            )}
            <RoundButton
              size="l"
              className={isFavorite ? styles.favorite_active : undefined}
              hint_text={isFavorite ? "取消關注" : "加入關注"}
              onClick={changeFavStatus}
            >
              {isFavorite ? (
                <Icons.IconHeartFill sideLength="18" />
              ) : (
                <Icons.IconHeart sideLength="18" />
              )}
            </RoundButton>
          </>
        }
      />
      {state.didStockInfoFail && (
        <div className={styles.inline_notice}>
          <span>資料暫時無法更新，畫面顯示的是最近一次取得的資訊。</span>
          <button type="button" onClick={() => refreshStockInfo(sid)}>
            重試
          </button>
        </div>
      )}
      <div
        className={`${styles.main} ${isTwoColumnLayout ? styles.two_columns : ""}`}
        {...swipeHandlers}
      >
        {sections}
        <SpeedDial defaultSid={sid} />
        <div
          className={`${styles.switch_hint_icon_for_mobile} ${styles.left} ${
            state.switchDirection === "prev" ? styles.active : ""
          }`}
        />
        <div
          className={`${styles.switch_hint_icon_for_mobile} ${styles.right} ${
            state.switchDirection === "next" ? styles.active : ""
          }`}
        />
      </div>
    </>
  );
}

type Tone = "red" | "green" | "gray";

function getTone(shownValue: number): Tone {
  return shownValue > 0 ? "red" : shownValue < 0 ? "green" : "gray";
}

export default memo(Details);

async function calculateInventoryHistogramChartData(sid: string): Promise<number[]> {
  const worker = new Worker(
    new URL("../../../workers/histogramChartWorker.ts", import.meta.url),
    // The dev server serves the worker unbundled, so it must run as a module to import.
    { type: "module" },
  );
  // Read from store, not the selected trade records: loadStockDetail awaits this
  // worker, and the user may navigate to another stock before it finishes.
  worker.postMessage(store.getState().tradeRecord.sidTradeRecordsMap[sid] ?? []);
  return await new Promise<number[]>((resolve) => {
    worker.onmessage = (event) => {
      worker.terminate();
      resolve(event.data);
    };
  });
}
