import { memo, type ReactElement, useEffect, useMemo, useState } from "react";

import { useAddOrSearchOpener } from "../../../components/AddOrSearchModal/AddOrSearchModal";
import Button from "../../../components/Button/Button";
import ClauseText from "../../../components/ClauseText/ClauseText";
import DollarSign from "../../../components/DollarSign/DollarSign";
import { LoadFailedState } from "../../../components/EmptyState/EmptyState";
import MarketIndexSummary from "../../../components/MarketIndexSummary/MarketIndexSummary";
import MarketValuePieChart from "../../../components/MarketValuePieChart/MarketValuePieChart";
import { formatMoney } from "../../../components/moneyFormat";
import PercentSign from "../../../components/PercentSign/PercentSign";
import { formatSignedRate } from "../../../components/rateFormat";
import SegmentedControl from "../../../components/SegmentedControl/SegmentedControl";
import SimpleCashInvestedLineChart from "../../../components/SimpleCashInvestedLineChart/SimpleCashInvestedLineChart";
import SpeedDial from "../../../components/SpeedDial/SpeedDial";
import SummaryCard from "../../../components/SummaryCard/SummaryCard";
import * as Icons from "../../../icons";
import { useAppDispatch, useAppSelector } from "../../../redux/hooks";
import {
  type AccountDataKind,
  useLoadStatus,
} from "../../../redux/slices/LoadStatusSlice";
import { changeDashboardDaysToShow } from "../../../redux/slices/MainPageSlice";
import {
  selectAccountLedger,
  selectNetHandlingFee,
} from "../../../redux/slices/TradeRecordSlice";
import { roundAmount } from "../../../utils/amount";
import { getTodayDateString } from "../../../utils/date";
import Env from "../../../utils/env";
import { makeDailyCashInvested } from "../../../utils/ledger";
import { getSidMarketValueMap, getTotalMarketValue } from "../../../utils/market";
import { calculateXirr } from "../../../utils/xirr";
import styles from "./Dashboard.module.scss";

const USED_DATA_KINDS: AccountDataKind[] = [
  "tradeRecords",
  "cashDividendRecords",
  "handlingFeeDiscounts",
];

// PERF-R2: what the dashboard works out once there are trade records.
const ONBOARDING_FEATURES = [
  {
    Icon: Icons.IconChartHistogram,
    title: "投入金額",
    description: "買進手上這些股票花了多少錢。",
  },
  {
    Icon: Icons.IconBriefcase,
    title: "投資組合",
    description: "每檔股票現在的市值和占比。",
  },
  {
    Icon: Icons.IconCoin,
    title: "年化報酬率",
    description: "股利、手續費和稅都算在內的每年報酬率。",
  },
];

function Dashboard() {
  const tradeRecords = useAppSelector((state) => state.tradeRecord.tradeRecords);
  const {
    sidInventoryMap,
    sidSharesMap,
    sidGainMap,
    totalCashInvested,
    cashInvestedByDealDate,
  } = useAppSelector(selectAccountLedger);
  const cashDividendRecords = useAppSelector(
    (state) => state.cashDividend.cashDividendRecords,
  );
  const sidStockInfoMap = useAppSelector((state) => state.stockInfo.sidStockInfoMap);
  const handlingFeeDiscountRecords = useAppSelector(
    (state) => state.handlingFeeDiscount.handlingFeeDiscountRecords,
  );
  const dashboardDaysToShow = useAppSelector(
    (state) => state.mainPage.dashboardDaysToShow,
  );
  const netHandlingFee = useAppSelector(selectNetHandlingFee);
  const dispatch = useAppDispatch();
  const loadStatus = useLoadStatus(USED_DATA_KINDS);
  const { openAddOrSearch, addOrSearchModal } = useAddOrSearchOpener();
  const today = getTodayDateString();
  const [animatedTotalCashInvested, setAnimatedTotalCashInvested] = useState(0);

  useEffect(() => {
    if (animatedTotalCashInvested === totalCashInvested) return;
    const animationFrameId = requestAnimationFrame(() =>
      setAnimatedTotalCashInvested((current) =>
        Math.min(
          current + Math.max(1, (totalCashInvested - current) / 2.5),
          totalCashInvested,
        ),
      ),
    );
    return () => cancelAnimationFrame(animationFrameId);
  }, [animatedTotalCashInvested, totalCashInvested]);

  // The charts are built only when their data changes, so the animation above does not
  // make ECharts redraw them on every frame.
  const cashInvestedLineChart = useMemo(
    () => (
      <SimpleCashInvestedLineChart
        {...makeDailyCashInvested(cashInvestedByDealDate, today, dashboardDaysToShow)}
      />
    ),
    [cashInvestedByDealDate, today, dashboardDaysToShow],
  );

  const sidMarketValueMap = useMemo(
    () => getSidMarketValueMap(sidStockInfoMap, sidInventoryMap, sidSharesMap),
    [sidStockInfoMap, sidInventoryMap, sidSharesMap],
  );
  const totalMarketValue = useMemo(
    () => getTotalMarketValue(sidMarketValueMap),
    [sidMarketValueMap],
  );
  const marketValuePieChart = useMemo(
    () => (
      <MarketValuePieChart
        sidMarketValueMap={sidMarketValueMap}
        totalMarketValue={totalMarketValue}
      />
    ),
    [sidMarketValueMap, totalMarketValue],
  );

  const xirr = useMemo(
    () =>
      calculateXirr(
        tradeRecords,
        handlingFeeDiscountRecords,
        cashDividendRecords,
        // PERF-R10: one holding without a price leaves the annualized return unknown.
        Object.values(sidMarketValueMap).includes(null) ? null : totalMarketValue,
      ),
    [
      tradeRecords,
      handlingFeeDiscountRecords,
      cashDividendRecords,
      sidMarketValueMap,
      totalMarketValue,
    ],
  );
  const totalEarning = useMemo(
    () =>
      Object.values(sidGainMap).reduce((sum, gain) => sum + gain, 0) +
      cashDividendRecords.reduce((sum, record) => sum + record.cash_dividend, 0),
    [sidGainMap, cashDividendRecords],
  );

  const realizedGainCard = (
    <SummaryCard title="實現損益" to={`${Env.frontendRootPath}earning-analysis`}>
      {formatMoney(roundAmount(totalEarning), { signed: true })}
    </SummaryCard>
  );
  const handlingFeeCard = (
    <SummaryCard title="費用與稅(-)" to={`${Env.frontendRootPath}handling-fee`}>
      {formatMoney(netHandlingFee)}
    </SummaryCard>
  );

  const renderOneColumn = (): ReactElement => {
    const hasCashDividends = cashDividendRecords.length > 0;
    const hasDiscounts = handlingFeeDiscountRecords.length > 0;

    // One tree for the loading, failed and first-use states, so the market index card
    // stays mounted when the loading or a retry ends without trade records: a click on
    // it would otherwise be lost.
    return (
      <div className={`${styles.main} ${styles.one_column}`}>
        {/* Main's loading screen covers the page until its data first loads. */}
        {loadStatus.status !== "loading" && <SpeedDial />}
        <MarketIndexSummary />
        {loadStatus.failure && <LoadFailedState failure={loadStatus.failure} />}
        {loadStatus.status === "ready" && (
          <>
            <section
              className={styles.onboarding}
              aria-labelledby="dashboardOnboardingTitle"
            >
              <div className={styles.onboarding_copy}>
                <h2 id="dashboardOnboardingTitle">記下你的第一筆交易</h2>
                <div className={styles.onboarding_actions}>
                  <Button
                    variant="primary_fill"
                    size="l"
                    round
                    onClick={() => openAddOrSearch("createTradeRecord")}
                  >
                    新增交易紀錄
                  </Button>
                  <Button
                    variant="primary"
                    size="l"
                    round
                    onClick={() => openAddOrSearch("search")}
                  >
                    搜尋股票
                  </Button>
                </div>
              </div>
              <div className={styles.features}>
                <p>記下之後，這裡會顯示：</p>
                <ul>
                  {ONBOARDING_FEATURES.map(({ Icon, title, description }) => (
                    <li key={title}>
                      <span className={styles.feature_icon}>
                        <Icon sideLength="24" />
                      </span>
                      <strong>{title}</strong>
                      <span className={styles.feature_description}>
                        <ClauseText text={description} />
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
            {(hasCashDividends || hasDiscounts) && (
              <div className={styles.onboarding_cards}>
                {hasCashDividends && realizedGainCard}
                {hasDiscounts && handlingFeeCard}
              </div>
            )}
          </>
        )}
      </div>
    );
  };

  const renderFull = (): ReactElement => {
    // HOLD-R9
    const hasHoldings = Object.keys(sidInventoryMap).length > 0;
    return (
      <div className={styles.main}>
        <SpeedDial />
        <div className={styles.left}>
          <MarketIndexSummary />
          <div className={styles.lower}>
            <div className={styles.cash_invested_text}>
              <div className={styles.title}>投入金額</div>
              <div className={styles.cash_invested}>
                ${roundAmount(animatedTotalCashInvested).toLocaleString()}
              </div>
            </div>
            <div className={styles.body}>
              <div className={styles.cash_invested_chart_container}>
                {cashInvestedLineChart}
              </div>
              <div className={styles.controls}>
                <SegmentedControl
                  label="投入金額圖表時間區間"
                  options={[
                    { label: "1M", value: "30" },
                    { label: "1Q", value: "91" },
                    { label: "1Y", value: "365" },
                    { label: "ALL", value: "Infinity" },
                  ]}
                  value={String(dashboardDaysToShow)}
                  onChange={(value: string) =>
                    dispatch(
                      changeDashboardDaysToShow(
                        value === "Infinity" ? Infinity : Number(value),
                      ),
                    )
                  }
                />
              </div>
            </div>
          </div>
        </div>
        <div className={styles.right}>
          {hasHoldings && (
            <div className={styles.upper}>
              <div className={styles.title}>投資組合</div>
              <div className={styles.market_value_chart_container}>
                {marketValuePieChart}
                <div className={styles.chart_center}>
                  <div className={styles.upper}>目前市值</div>
                  <div className={styles.lower}>
                    {totalMarketValue === null ? (
                      "--"
                    ) : (
                      <>
                        <DollarSign />
                        {roundAmount(totalMarketValue).toLocaleString()}
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
          <SummaryCard title="年化報酬率">
            {xirr === null ? (
              "--"
            ) : (
              <>
                {formatSignedRate(xirr)}
                <PercentSign />
              </>
            )}
          </SummaryCard>
          {realizedGainCard}
          {handlingFeeCard}
        </div>
      </div>
    );
  };

  // The editor stays outside the page's two layouts: saving the first trade record
  // switches the layout, and the editor must stay open to show its completion view.
  return (
    <>
      {loadStatus.status !== "ready" || tradeRecords.length === 0
        ? renderOneColumn()
        : renderFull()}
      {addOrSearchModal}
    </>
  );
}

export default memo(Dashboard);
