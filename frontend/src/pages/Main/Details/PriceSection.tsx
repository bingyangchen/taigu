import { type RefObject, useId } from "react";

import { DollarSign, Skeleton } from "../../../components";
import {
  formatStockChange,
  formatTrimmedStockPrice,
} from "../../../components/stockPriceFormat";
import { useAppSelector } from "../../../redux/hooks";
import type { StockDetailChartMode } from "../../../redux/slices/MainPageSlice";
import { formatDateWithWeekday } from "../../../utils/date";
import { DELISTED_TEXT, isDelisted } from "../../../utils/market";
import { formatVolumeLots } from "../Market/marketRow";
import PriceChart from "./PriceChart";
import styles from "./PriceSection.module.scss";
import { SectionFrame } from "./Section";
import { getToneClass } from "./tone";

interface Props {
  sid: string;
  headingRef: RefObject<HTMLHeadingElement | null>;
  chartMode: StockDetailChartMode;
  onRetryChart: () => void;
}

/** The stock's name, its latest quote (STOCK-R2) and its price chart. */
export default function PriceSection({
  sid,
  headingRef,
  chartMode,
  onRetryChart,
}: Props) {
  const headingId = useId();
  const stockInfo = useAppSelector(
    (rootState) => rootState.stockInfo.sidStockInfoMap[sid],
  );
  const isStockDelisted = isDelisted(stockInfo);
  const change = stockInfo?.fluct_price ?? 0;
  return (
    <SectionFrame titleId={headingId} className={styles.price_section}>
      <div className={styles.stock_info}>
        <div className={styles.stock_heading}>
          <h1 ref={headingRef} id={headingId} className={styles.company_name}>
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
          <span
            className={`${styles.price_change} ${getToneClass(isStockDelisted ? 0 : change)}`}
          >
            {isStockDelisted
              ? DELISTED_TEXT
              : formatStockChange(change, (stockInfo?.close ?? 0) - change)}
          </span>
          <span className={styles.trade_quantity}>
            成交 {formatVolumeLots(stockInfo?.quantity ?? 0)} 張
          </span>
        </div>
        {stockInfo && (
          <div className={styles.quote_date}>
            行情日期{" "}
            {stockInfo.date === null ? (
              "--"
            ) : (
              <time dateTime={stockInfo.date}>
                {formatDateWithWeekday(stockInfo.date)}
              </time>
            )}
          </div>
        )}
      </div>
      <PriceChart sid={sid} mode={chartMode} onRetry={onRetryChart} />
    </SectionFrame>
  );
}
