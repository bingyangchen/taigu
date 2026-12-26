import { type ReactNode, useMemo } from "react";

import { Button, DollarSign, PercentSign } from "../../../components";
import { formatMoney } from "../../../components/moneyFormat";
import { formatSignedRate, roundRate } from "../../../components/rateFormat";
import { formatPerShareAmount } from "../../../components/stockPriceFormat";
import { useAppSelector } from "../../../redux/hooks";
import { selectAccountLedger } from "../../../redux/slices/TradeRecordSlice";
import { roundAmount } from "../../../utils/amount";
import { calculateMarketValue } from "../../../utils/market";
import { splitHeldShares } from "../../../utils/recordEditor";
import { calculateXirr } from "../../../utils/xirr";
import Section, { SectionLoadError, SectionSkeleton } from "./Section";
import styles from "./SummarySection.module.scss";
import { getToneClass } from "./tone";
import { useStockRecordCount } from "./useStockRecordCount";

interface Props {
  sid: string;

  /** Whether it has the page's narrow second column, where the numbers are rows. */
  isInSideColumn: boolean;
  onCreateTradeRecord: () => void;
}

/** What the user has put into the stock and got out of it (STOCK-R6). */
export default function SummarySection({
  sid,
  isInSideColumn,
  onCreateTradeRecord,
}: Props) {
  const { recordCount, status, failure } = useStockRecordCount(sid);

  let content: ReactNode;
  if (status === "loading") {
    content = <SectionSkeleton />;
  } else if (failure) {
    content = <SectionLoadError text="無法取得你的紀錄。" failure={failure} />;
  } else if (recordCount === 0) {
    content = (
      <div className={styles.empty}>
        <span>你還沒有這檔股票的交易紀錄。</span>
        <Button variant="primary_fill" size="l" onClick={onCreateTradeRecord}>
          新增交易紀錄
        </Button>
      </div>
    );
  } else {
    content = <Numbers sid={sid} isInGrid={!isInSideColumn} />;
  }
  return (
    <Section title="投資摘要" className={styles.summary}>
      {content}
    </Section>
  );
}

function Numbers({ sid, isInGrid }: { sid: string; isInGrid: boolean }) {
  const ledger = useAppSelector(selectAccountLedger);
  const shares = ledger.sidSharesMap[sid] ?? 0;
  const cashInvested = ledger.sidCashInvestedMap[sid] ?? 0;
  const totalCashDividend = useAppSelector(
    (rootState) => rootState.cashDividend.sidTotalCashDividendMap[sid] ?? 0,
  );
  const stockInfo = useAppSelector(
    (rootState) => rootState.stockInfo.sidStockInfoMap[sid],
  );
  const marketValue = calculateMarketValue(stockInfo, shares);
  const xirr = useStockXirr(sid, marketValue);

  // HOLD-R1: only a holding has shares in its inventory.
  const hasInventory = ledger.sidInventoryMap[sid] !== undefined;

  // The tones follow the shown, rounded values, so a value shown as 0 stays neutral.
  const shownGain = roundAmount((ledger.sidGainMap[sid] ?? 0) + totalCashDividend);
  const shownXirr = xirr === null ? null : roundRate(xirr);
  const heldShares = splitHeldShares(shares);
  return (
    <>
      {hasInventory && (
        <UnrealizedGain marketValue={marketValue} cashInvested={cashInvested} />
      )}
      <div className={`${styles.numbers} ${isInGrid ? styles.in_grid : ""}`}>
        <Row label="市值">
          {marketValue === null ? (
            "--"
          ) : (
            <>
              <DollarSign />
              {roundAmount(marketValue).toLocaleString()}
            </>
          )}
        </Row>
        <Row label="現金投入">
          <DollarSign />
          {roundAmount(cashInvested).toLocaleString()}
        </Row>
        <Row label="庫存">
          {heldShares.value}
          <span className={styles.unit}>{heldShares.unit}</span>
        </Row>
        <Row label="平均成本">
          {hasInventory ? (
            <>
              <DollarSign />
              {formatPerShareAmount(cashInvested / shares)}
            </>
          ) : (
            "--"
          )}
        </Row>
        <Row label="實現損益" toneClass={getToneClass(shownGain)}>
          {formatMoney(shownGain, { signed: true })}
        </Row>
        <Row
          label="年化報酬率"
          toneClass={shownXirr === null ? "" : getToneClass(shownXirr)}
        >
          {shownXirr === null ? (
            "--"
          ) : (
            <>
              {formatSignedRate(shownXirr)}
              <PercentSign />
            </>
          )}
        </Row>
      </div>
    </>
  );
}

function useStockXirr(sid: string, marketValue: number | null): number | null {
  const tradeRecords = useAppSelector(selectAccountLedger).sidTradeRecordsMap[sid];
  const cashDividendRecords = useAppSelector(
    (rootState) => rootState.cashDividend.cashDividendRecords,
  );
  return useMemo(
    () =>
      calculateXirr(
        tradeRecords ?? [],
        [],
        cashDividendRecords.filter((record) => record.sid === sid),
        marketValue,
      ),
    [tradeRecords, cashDividendRecords, sid, marketValue],
  );
}

/** "--" until the stock has a price. */
function UnrealizedGain({
  marketValue,
  cashInvested,
}: {
  marketValue: number | null;
  cashInvested: number;
}) {
  const gain = marketValue === null ? null : marketValue - cashInvested;
  const shownGain = gain === null ? null : roundAmount(gain);
  const shownRate =
    gain === null || !cashInvested ? null : roundRate(gain / cashInvested);
  return (
    <div className={styles.lead}>
      <div className={styles.lead_label}>未實現損益</div>
      <div className={styles.lead_value}>
        <span className={shownGain === null ? undefined : getToneClass(shownGain)}>
          {shownGain === null ? "--" : formatMoney(shownGain, { signed: true })}
        </span>
        <span
          className={`${styles.lead_rate} ${
            shownRate === null ? "" : getToneClass(shownRate)
          }`}
        >
          {shownRate === null ? "--" : `${formatSignedRate(shownRate)}%`}
        </span>
      </div>
    </div>
  );
}

function Row({
  label,
  toneClass = "",
  children,
}: {
  label: string;
  toneClass?: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.row}>
      <span className={styles.row_label}>{label}</span>
      <span className={`${styles.row_value} ${toneClass}`}>{children}</span>
    </div>
  );
}
