import { type ReactNode, useMemo } from "react";

import Button from "../../../components/Button/Button";
import HistoricalPriceLineChart from "../../../components/HistoricalPriceLineChart/HistoricalPriceLineChart";
import SegmentedControl, {
  type SegmentedControlOption,
} from "../../../components/SegmentedControl/SegmentedControl";
import SkeletonOverlay from "../../../components/Skeleton/SkeletonOverlay";
import {
  buildStockIntradayChartData,
  hasStockIntradayPlottedData,
} from "../../../components/StockIntradayLineChart/stockIntradayChartData";
import StockIntradayLineChart from "../../../components/StockIntradayLineChart/StockIntradayLineChart";
import { formatStockChange } from "../../../components/stockPriceFormat";
import { useAppDispatch, useAppSelector } from "../../../redux/hooks";
import {
  changeStockDetailChartMode,
  type StockDetailChartMode,
} from "../../../redux/slices/MainPageSlice";
import type { StockInfo } from "../../../types";
import { makeRetryHandler } from "../../../utils/appUpdate";
import { getTodayDateString } from "../../../utils/date";
import {
  HISTORY_RANGE_TO_DAYS,
  HISTORY_RANGE_TO_NAME,
  HISTORY_RANGES,
  type HistoryRange,
  isDelisted,
  makeDailyHistory,
} from "../../../utils/market";
import { useIsNarrowLayout } from "../../../utils/mediaQuery";
import { useHasChanged } from "../../../utils/useHasChanged";
import styles from "./PriceSection.module.scss";
import { getToneClass } from "./tone";

interface Props {
  sid: string;
  mode: StockDetailChartMode;
  onRetry: () => void;
}

const HISTORY_RANGE_OPTIONS: SegmentedControlOption[] = HISTORY_RANGES.map((range) => ({
  label: range,
  value: range,
}));
const MODE_OPTIONS: SegmentedControlOption[] = [
  { label: "今日", value: "intraday" },
  ...HISTORY_RANGE_OPTIONS,
];

export default function PriceChart({ sid, mode, onRetry }: Props) {
  const dispatch = useAppDispatch();
  const isNarrowLayout = useIsNarrowLayout();
  const isStockDelisted = useAppSelector((rootState) =>
    isDelisted(rootState.stockInfo.sidStockInfoMap[sid]),
  );

  const hasModeChanged = useHasChanged(mode);
  const panelClass = `${styles.chart_panel} ${hasModeChanged ? styles.fading_in : ""}`;
  const modeControl = (
    <div className={styles.chart_controls}>
      <SegmentedControl
        label="走勢區間"
        options={isStockDelisted ? HISTORY_RANGE_OPTIONS : MODE_OPTIONS}
        value={mode}
        onChange={(value) =>
          dispatch(changeStockDetailChartMode(value as StockDetailChartMode))
        }
      />
    </div>
  );
  return (
    <>
      <div className={styles.chart_caption}>
        {mode === "intraday" ? (
          <span>今日走勢</span>
        ) : (
          <RangeChange sid={sid} range={mode} />
        )}
      </div>
      {!isNarrowLayout && modeControl}
      <div
        className={styles.chart}
        aria-label={
          mode === "intraday" ? "今日走勢" : `${HISTORY_RANGE_TO_NAME[mode]}收盤價走勢`
        }
      >
        {mode === "intraday" ? (
          <IntradayPanel sid={sid} className={panelClass} onRetry={onRetry} />
        ) : (
          <ClosesPanel
            key={mode}
            sid={sid}
            range={mode}
            className={panelClass}
            onRetry={onRetry}
          />
        )}
      </div>
      {isNarrowLayout && modeControl}
    </>
  );
}

function RangeChange({ sid, range }: { sid: string; range: HistoryRange }) {
  const { history, didFail } = useCloses(sid, range);
  if (didFail || history.values.length === 0) return null;
  const { values } = history;
  const first = values[0];
  const change = Math.round((values[values.length - 1] - first) * 100) / 100;
  return (
    <>
      <span>{HISTORY_RANGE_TO_NAME[range]}</span>
      <span className={`${styles.price_change} ${getToneClass(change)}`}>
        {formatStockChange(change, first)}
      </span>
    </>
  );
}

interface PanelProps {
  sid: string;
  className: string;
  onRetry: () => void;
}

function IntradayPanel({ sid, className, onRetry }: PanelProps) {
  const prices = useAppSelector(
    (rootState) => rootState.stockInfo.sidIntradayPricesMap[sid],
  );
  const status = useAppSelector(
    (rootState) => rootState.stockInfo.sidIntradayPricesStatusMap[sid],
  );
  const data = useMemo(() => prices && buildStockIntradayChartData(prices), [prices]);
  const isLoading = status === "loading";
  const hasPlottedData = prices !== undefined && hasStockIntradayPlottedData(prices);

  let content: ReactNode = null;
  if (status === "failed" && !prices) {
    content = <ChartFailure onRetry={onRetry} />;
  } else if (!isLoading && !hasPlottedData) {
    content = <EmptyChart title="盤中尚未有成交資料" text="開盤後會顯示今日走勢。" />;
  } else if (data) {
    content = (
      <StockIntradayLineChart
        data={data}
        prevClosePrice={prices?.yesterday_price ?? 0}
      />
    );
  }
  return (
    <>
      {isLoading && !hasPlottedData && (
        <SkeletonOverlay className={styles.chart_overlay} />
      )}
      <div className={className}>{content}</div>
    </>
  );
}

function ClosesPanel({
  sid,
  range,
  className,
  onRetry,
}: PanelProps & { range: HistoryRange }) {
  const { history, status, didFail } = useCloses(sid, range);
  const isLoading = status === "loading";
  const isEmpty = history.dates.length === 0;

  let content: ReactNode;
  if (didFail) {
    content = <ChartFailure onRetry={onRetry} />;
  } else if (status === "ready" && isEmpty) {
    content = (
      <EmptyChart title="目前沒有歷史價格資料" text="稍後更新後會顯示走勢圖。" />
    );
  } else {
    content = (
      <HistoricalPriceLineChart
        dates={history.dates}
        values={history.values}
        previousValues={history.previousValues}
        isWaiting={isLoading}
      />
    );
  }
  return (
    <>
      {isLoading && isEmpty && <SkeletonOverlay className={styles.chart_overlay} />}
      <div className={className}>{content}</div>
    </>
  );
}

function useCloses(sid: string, range: HistoryRange) {
  const closes = useAppSelector(
    (rootState) => rootState.stockInfo.sidHistoricalPricesMap[sid],
  );
  const quote = useAppSelector((rootState) => rootState.stockInfo.sidStockInfoMap[sid]);
  const status = useAppSelector(
    (rootState) => rootState.stockInfo.sidHistoricalPricesStatusMap[sid],
  );
  const today = getTodayDateString();
  const history = useMemo(
    () =>
      makeDailyHistory(
        closes && addQuote(closes, quote),
        HISTORY_RANGE_TO_DAYS[range],
        today,
      ),
    [closes, quote, range, today],
  );

  // STOCK-R19: a chart that has drawn the closes keeps them when a later fetch fails.
  return { history, status, didFail: status === "failed" && !closes };
}

// On the quote's trading date, so a day the market is closed adds no point. A stock
// without a quote yet has no point of it (STOCK-R5).
function addQuote(
  dateToClose: Record<string, number>,
  quote: StockInfo | undefined,
): Record<string, number> {
  return quote?.date ? { ...dateToClose, [quote.date]: quote.close } : dateToClose;
}

function ChartFailure({ onRetry }: { onRetry: () => void }) {
  return (
    <div className={styles.chart_message} role="status">
      <div>無法取得走勢</div>
      <span>可能是網路或服務暫時出了問題。</span>
      <Button
        type="button"
        variant="primary"
        size="l"
        className={styles.chart_retry_button}
        onClick={makeRetryHandler(onRetry)}
      >
        重試
      </Button>
    </div>
  );
}

function EmptyChart({ title, text }: { title: string; text: string }) {
  return (
    <div className={styles.chart_message}>
      <div>{title}</div>
      <span>{text}</span>
    </div>
  );
}
