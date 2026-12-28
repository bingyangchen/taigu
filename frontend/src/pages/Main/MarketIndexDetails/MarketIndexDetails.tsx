import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import LiveIndicator from "../../../components/LiveIndicator/LiveIndicator";
import { useIsMarketIndexLive } from "../../../components/LiveIndicator/useIsMarketIndexLive";
import MarketIndexHistoricalLineChart from "../../../components/MarketIndexHistoricalLineChart/MarketIndexHistoricalLineChart";
import MarketIndexIntradayLineChart from "../../../components/MarketIndexIntradayLineChart/MarketIndexIntradayLineChart";
import PageHeader from "../../../components/PageHeader/PageHeader";
import SegmentedControl, {
  type SegmentedControlOption,
} from "../../../components/SegmentedControl/SegmentedControl";
import Skeleton from "../../../components/Skeleton/Skeleton";
import SpeedDial from "../../../components/SpeedDial/SpeedDial";
import { useAppDispatch, useAppSelector } from "../../../redux/hooks";
import {
  fetchMarketIndexHistoricalPrices,
  fetchRealtimeMarketIndex,
  type MarketIndexQueryStatus,
} from "../../../redux/slices/StockInfoSlice";
import type { MarketId } from "../../../types";
import { makeRetryHandler } from "../../../utils/appUpdate";
import { getTodayDateString } from "../../../utils/date";
import Env from "../../../utils/env";
import { HISTORY_RANGE_TO_DAYS, HISTORY_RANGES } from "../../../utils/market";
import {
  formatIndexChange,
  formatIndexPoints,
  formatMarketIndexDate,
  getSharedMarketIndexDate,
  makeMarketIndexHistory,
  makeMarketIndexQuote,
  MARKET_ID_TO_INDEX_NAME,
  MARKET_IDS,
  type MarketIndexQuote,
} from "../../../utils/marketIndex";
import { navigateBack } from "../../../utils/router";
import styles from "./MarketIndexDetails.module.scss";

interface ChartRange extends SegmentedControlOption {
  // null shows the intraday charts.
  historyDays: number | null;
}

const CHART_RANGES: ChartRange[] = [
  { label: "今日", value: "intraday", historyDays: null },
  ...HISTORY_RANGES.map((range) => ({
    label: range,
    value: range,
    historyDays: HISTORY_RANGE_TO_DAYS[range],
  })),
  { label: "ALL", value: "ALL", historyDays: Infinity },
];

function getChartRange(value: string): ChartRange {
  const range = CHART_RANGES.find((option) => option.value === value);
  if (!range) throw new Error(`Unknown chart range: ${value}`);
  return range;
}

function RetryButton({
  isRetrying,
  onRetry,
}: {
  isRetrying: boolean;
  onRetry: () => void;
}) {
  return (
    <button
      aria-disabled={isRetrying}
      className={styles.retry}
      type="button"
      onClick={isRetrying ? undefined : makeRetryHandler(onRetry)}
    >
      重試
    </button>
  );
}

function ChartStatus({
  isHistorical,
  status,
  onRetry,
}: {
  isHistorical: boolean;
  status: MarketIndexQueryStatus;
  onRetry: () => void;
}) {
  const trend = isHistorical ? "歷史走勢" : "盤中走勢";
  const isRetrying = status === "retrying";
  const isLoading = status === "loading" || status === "idle" || isRetrying;
  return (
    <div className={styles.chart_status}>
      <div role="status">
        {isLoading ? (
          <>
            <Skeleton size="small" />
            <span>正在載入{trend}</span>
          </>
        ) : status === "failed" ? (
          <span>{trend}載入失敗</span>
        ) : (
          <span>目前沒有{trend}</span>
        )}
      </div>
      {(status === "failed" || isRetrying) && (
        <RetryButton isRetrying={isRetrying} onRetry={onRetry} />
      )}
    </div>
  );
}

function MarketChart({
  historyDays,
  market,
  quote,
  sharedDate,
  isSharedIntradayError,
}: {
  historyDays: ChartRange["historyDays"];
  market: MarketId;
  quote: MarketIndexQuote;
  sharedDate: string | null;
  isSharedIntradayError: boolean;
}) {
  const dispatch = useAppDispatch();
  const closingPrices = useAppSelector(
    (state) => state.stockInfo.marketIndexHistoricalPricesMap[market],
  );
  const historicalStatus = useAppSelector(
    (state) => state.stockInfo.marketIndexHistoricalStatus[market],
  );
  const intradayStatus = useAppSelector(
    (state) => state.stockInfo.marketIndexRealtimeStatus,
  );
  const today = getTodayDateString();
  const history = useMemo(
    () =>
      historyDays === null
        ? null
        : makeMarketIndexHistory(closingPrices, quote, historyDays, today),
    [closingPrices, quote, historyDays, today],
  );
  const isHistorical = history !== null;
  const status = isHistorical ? historicalStatus : intradayStatus;
  const hasChart = isHistorical
    ? history.dates.length > 0 &&
      (historicalStatus === "ready" || closingPrices !== undefined)
    : quote.points.length > 0;
  const name = MARKET_ID_TO_INDEX_NAME[market];
  const label = `${name}${isHistorical ? "歷史" : "今日"}走勢（點）`;
  const quoteDate = sharedDate ? null : formatMarketIndexDate(quote);

  return (
    <section className={styles.market} aria-labelledby={`market-index-${market}`}>
      <h2 id={`market-index-${market}`}>{name}</h2>
      <div className={styles.quote}>
        <strong>
          {quote.latestPrice === null ? "--" : formatIndexPoints(quote.latestPrice)}
        </strong>
        <span
          className={
            quote.change && quote.change > 0
              ? styles.up
              : quote.change && quote.change < 0
                ? styles.down
                : undefined
          }
        >
          {formatIndexChange(quote.change, quote.percent)}
        </span>
      </div>
      {quoteDate && <div className={styles.quote_date}>{quoteDate}</div>}
      <div className={styles.plot}>
        {hasChart ? (
          isHistorical ? (
            <MarketIndexHistoricalLineChart
              dates={history.dates}
              values={history.values}
              previousValues={history.previousValues}
              label={label}
            />
          ) : (
            <MarketIndexIntradayLineChart
              data={quote.points}
              prevClosePrice={quote.previousClose}
              label={label}
            />
          )
        ) : !isSharedIntradayError ? (
          <ChartStatus
            isHistorical={isHistorical}
            status={status}
            onRetry={() =>
              isHistorical
                ? dispatch(fetchMarketIndexHistoricalPrices({ market }))
                : dispatch(fetchRealtimeMarketIndex())
            }
          />
        ) : null}
      </div>
    </section>
  );
}

export default function MarketIndexDetails() {
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const [range, setRange] = useState<ChartRange>(CHART_RANGES[0]);
  const prices = useAppSelector((state) => state.stockInfo.marketIndexRealtimePrices);
  const dates = useAppSelector((state) => state.stockInfo.marketIndexRealtimeDates);
  const status = useAppSelector((state) => state.stockInfo.marketIndexRealtimeStatus);
  const quotes = useMemo(
    () => ({
      tse: makeMarketIndexQuote(prices.tse, dates.tse),
      otc: makeMarketIndexQuote(prices.otc, dates.otc),
    }),
    [prices, dates],
  );
  const sharedDate = getSharedMarketIndexDate(quotes.tse, quotes.otc);
  const isLive = useIsMarketIndexLive();
  const isSharedIntradayError =
    range.historyDays === null &&
    (status === "failed" || status === "retrying") &&
    quotes.tse.latestPrice === null &&
    quotes.otc.latestPrice === null;

  useEffect(() => {
    for (const market of MARKET_IDS) {
      dispatch(fetchMarketIndexHistoricalPrices({ market }));
    }
  }, [dispatch]);

  function returnToDashboard() {
    if (location.state?.fromDashboard) {
      navigateBack({ location, navigate }, Env.frontendRootPath);
    } else {
      navigate(Env.frontendRootPath, { replace: true });
    }
  }

  return (
    <>
      <PageHeader
        className={styles.page_header}
        title="大盤指數"
        backHint="回儀表板"
        onBack={returnToDashboard}
        titleAddon={isLive && <LiveIndicator />}
      />
      <div className={styles.main}>
        {sharedDate && (
          <time className={styles.shared_date} dateTime={sharedDate}>
            {formatMarketIndexDate(quotes.tse)}
          </time>
        )}
        <SpeedDial />
        <div className={styles.surface}>
          <div className={styles.toolbar}>
            <SegmentedControl
              label="兩個指數的走勢區間"
              optionWidth="var(--range-option-width)"
              options={CHART_RANGES}
              value={range.value}
              onChange={(value) => setRange(getChartRange(value))}
            />
          </div>
          {isSharedIntradayError && (
            <div className={styles.shared_error}>
              <span role="status">
                {status === "retrying" ? "正在載入盤中走勢" : "盤中行情載入失敗"}
              </span>
              <RetryButton
                isRetrying={status === "retrying"}
                onRetry={() => dispatch(fetchRealtimeMarketIndex())}
              />
            </div>
          )}
          <div className={styles.markets}>
            {MARKET_IDS.map((market) => (
              <MarketChart
                key={market}
                market={market}
                historyDays={range.historyDays}
                quote={quotes[market]}
                sharedDate={sharedDate}
                isSharedIntradayError={isSharedIntradayError}
              />
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
