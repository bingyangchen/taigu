import type { EChartsOption } from "echarts";
import React, {
  memo,
  MouseEventHandler,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";

import {
  Button,
  Chart,
  ClauseText,
  DollarSign,
  EmptyState,
  HandlingFeeDiscountEditor,
  InfiniteScrollSentinel,
  ListRow,
  LoadFailedState,
  PageHeader,
  SegmentedControl,
  SpeedDial,
} from "../../../components";
import { useAddOrSearchOpener } from "../../../components/AddOrSearchModal/AddOrSearchModal";
import { formatMoney } from "../../../components/moneyFormat";
import { useAppSelector } from "../../../redux/hooks";
import { type AccountData, useLoadStatus } from "../../../redux/loadStatus";
import { selectNetHandlingFee } from "../../../redux/slices/TradeRecordSlice";
import { COLORS, FONT_SIZES } from "../../../styles/tokens";
import type { HandlingFeeDiscount, TradeRecord } from "../../../types";
import Env from "../../../utils/env";
import { getDiscountTitle } from "../../../utils/handlingFeeDiscount";
import { useIsNarrowLayout } from "../../../utils/mediaQuery";
import { navigateBack } from "../../../utils/router";
import { useListViewSaving, useSavedListView } from "../useListViewHistory";
import styles from "./HandlingFee.module.scss";

const TIME_SPAN_OPTIONS_IN_DAYS = [182, 365, 1825, Infinity];

const USED_DATA: AccountData[] = ["tradeRecords", "handlingFeeDiscounts"];

function HandlingFee() {
  const netHandlingFee = useAppSelector(selectNetHandlingFee);
  const tradeRecords = useAppSelector((state) => state.tradeRecord.tradeRecords);
  const handlingFeeDiscountRecords = useAppSelector(
    (state) => state.handlingFeeDiscount.handlingFeeDiscountRecords,
  );
  const location = useLocation();
  const navigate = useNavigate();
  const isNarrowLayout = useIsNarrowLayout();
  const loadStatus = useLoadStatus(USED_DATA);
  const { openAddOrSearch, addOrSearchModal } = useAddOrSearchOpener();
  const savedListView = useSavedListView();
  const [daysToShow, setDaysToShow] = useState(
    savedListView?.daysToShow ?? TIME_SPAN_OPTIONS_IN_DAYS[0],
  );
  const [numberToShow, setNumberToShow] = useState(savedListView?.numberToShow ?? 15);
  const [activeModalName, setActiveModalName] = useState<"discountModal" | null>(null);
  const [animatedHandlingFee, setAnimatedHandlingFee] = useState(0);
  useListViewSaving({ daysToShow, numberToShow });

  // The total counts up to the net handling fee: one step right away whenever the fee
  // changes, then one step every 30 ms.
  useLayoutEffect(() => {
    setAnimatedHandlingFee((current) => makeNextAnimatedFee(current, netHandlingFee));
  }, [netHandlingFee]);
  useEffect(() => {
    if (animatedHandlingFee === netHandlingFee) return;
    const timer = setTimeout(
      () =>
        setAnimatedHandlingFee((current) =>
          makeNextAnimatedFee(current, netHandlingFee),
        ),
      30,
    );
    return () => clearTimeout(timer);
  }, [animatedHandlingFee, netHandlingFee]);

  // Building the chart only when its data changes keeps ECharts from redrawing it on
  // every step of the animation above.
  const handlingFeeChart = useMemo(
    () => (
      <Chart
        option={makeHandlingFeeChartOption(
          tradeRecords,
          handlingFeeDiscountRecords,
          daysToShow,
        )}
        style={{ height: "100%", width: "100%" }}
      />
    ),
    [tradeRecords, handlingFeeDiscountRecords, daysToShow],
  );

  const returnToDashboard = (): void => {
    navigateBack({ location, navigate }, Env.frontendRootPath);
  };
  const handleCreateDiscount = (): void => {
    if (isNarrowLayout) {
      navigate(`${Env.frontendRootPath}handling-fee/discounts/new`);
      return;
    }
    setActiveModalName("discountModal");
  };

  const makeEditModal = (
    discount: HandlingFeeDiscount,
  ): ((_hideModal: MouseEventHandler) => React.ReactNode) => {
    const EditModalComponent = (hideModal: MouseEventHandler) => {
      return <HandlingFeeDiscountEditor record={discount} hideModal={hideModal} />;
    };
    EditModalComponent.displayName = "EditModalComponent";
    return EditModalComponent;
  };

  const hasTradeRecords = tradeRecords.length > 0;
  const renderContent = (): React.ReactNode => {
    if (loadStatus.status === "failed") {
      return (
        <LoadFailedState
          isRetrying={loadStatus.isRetrying}
          onRetry={loadStatus.retry}
        />
      );
    }

    // Main's loading screen covers the page until the records first load.
    if (loadStatus.status === "loading") return null;
    return (
      <div className={styles.container}>
        <div
          className={`${styles.left_block} ${hasTradeRecords ? "" : styles.fit_content}`}
        >
          <div className={styles.handling_fee_section}>
            <div className={styles.title}>累積費用與稅</div>
            <div className={styles.total_handling_fee}>
              {formatMoney(Math.round(animatedHandlingFee))}
            </div>
          </div>
          {hasTradeRecords ? (
            <div className={styles.chart_section}>
              <div className={styles.chart_container}>{handlingFeeChart}</div>
              <div className={styles.controls}>
                <SegmentedControl
                  label="費用與稅圖表時間區間"
                  options={[
                    { label: "6M", value: "182" },
                    { label: "1Y", value: "365" },
                    { label: "5Y", value: "1825" },
                    { label: "ALL", value: "Infinity" },
                  ]}
                  value={String(daysToShow)}
                  onChange={(value: string) =>
                    setDaysToShow(value === "Infinity" ? Infinity : Number(value))
                  }
                />
              </div>
            </div>
          ) : (
            <EmptyState
              title="還沒有交易紀錄"
              description="費用與稅由交易紀錄產生，新增交易紀錄後，這裡會畫出每個月付了多少。"
              actions={[
                {
                  label: "新增交易紀錄",
                  onClick: () => openAddOrSearch("createTradeRecord"),
                },
              ]}
              isCompact
            />
          )}
        </div>
        <div className={styles.right_block}>
          <div className={styles.section_header}>
            <div className={styles.title}>手續費折讓</div>
            <Button variant="light" size="l" onClick={handleCreateDiscount}>
              新增折讓紀錄
            </Button>
          </div>
          {handlingFeeDiscountRecords.length === 0 ? (
            <p className={styles.empty_note}>
              <ClauseText text="券商退還的手續費記在這裡，會從累積費用與稅扣掉。" />
            </p>
          ) : (
            <div className={styles.record_list} data-page-scroll>
              {handlingFeeDiscountRecords
                .slice(0, numberToShow)
                .map((discount: HandlingFeeDiscount) => (
                  <ListRow
                    key={discount.id}
                    editModal={makeEditModal(discount)}
                    editPath={`${Env.frontendRootPath}handling-fee/discounts/${discount.id}/edit`}
                  >
                    <div className={styles.discount_row}>
                      <span className={styles.discount_title}>
                        {getDiscountTitle(discount.memo)}
                      </span>
                      <span className={styles.amount}>
                        <DollarSign />
                        {discount.amount.toLocaleString()}
                      </span>
                      <span className={styles.date}>{discount.date}</span>
                    </div>
                  </ListRow>
                ))}
              <InfiniteScrollSentinel
                hasMore={handlingFeeDiscountRecords.length > numberToShow}
                onLoadMore={() => setNumberToShow((count) => count * 2)}
              />
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {activeModalName === "discountModal" && (
        <HandlingFeeDiscountEditor hideModal={() => setActiveModalName(null)} />
      )}
      {addOrSearchModal}
      <PageHeader
        className={styles.page_header}
        title="費用與稅"
        backHint="回儀表板"
        onBack={returnToDashboard}
      />
      <div className={styles.main}>
        <SpeedDial />
        {renderContent()}
      </div>
    </>
  );
}

export default memo(HandlingFee);

function makeNextAnimatedFee(current: number, target: number): number {
  if (current === target) return current;
  return Math.min(current + Math.max(1, (target - current) / 2.5), target);
}

function makeHandlingFeeChartOption(
  tradeRecords: TradeRecord[],
  handlingFeeDiscountRecords: HandlingFeeDiscount[],
  daysToShow: number,
): EChartsOption {
  const monthlyData = getMonthlyHandlingFeeData(
    tradeRecords,
    handlingFeeDiscountRecords,
    daysToShow,
  );
  const months = monthlyData.map((item) => item.month);
  const values = monthlyData.map((item) => item.fee);
  const borderRadius = Math.max(1, Math.min(Math.floor(2500 / daysToShow), 10));
  return {
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      formatter: (params: any) => {
        const param = params[0];
        return `${param.name}<br/>${param.seriesName}: ${formatMoney(param.value)}`;
      },
    },
    grid: { left: "3%", right: "4%", bottom: "3%", top: "10%", containLabel: true },
    xAxis: {
      type: "category",
      data: months,
      axisLabel: {
        color: COLORS.textSecondary,
        fontSize: FONT_SIZES.chartTick,
        hideOverlap: true,
        formatter: (value: string) => {
          // `value` is "YYYY/MM", a format that new Date() is not specified to parse.
          const month = parseInt(value.split("/")[1], 10);
          return `${month}月`;
        },
      },
      axisLine: { show: false },
      axisTick: { show: false },
    },
    yAxis: {
      type: "value",
      axisLabel: {
        color: COLORS.textSecondary,
        fontSize: FONT_SIZES.chartTick,
        // A short viewport makes the chart short enough for the labels to collide.
        hideOverlap: true,
        formatter: (value: number) => {
          if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
          if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
          return value.toString();
        },
      },
      splitLine: { show: false },
      axisLine: { show: false },
      axisTick: { show: false },
    },
    series: [
      {
        name: "費用與稅",
        type: "bar",
        data: values,
        itemStyle: { color: COLORS.chartAccent, borderRadius: borderRadius },
      },
    ],
    backgroundColor: "transparent",
  };
}

function getMonthlyHandlingFeeData(
  tradeRecords: TradeRecord[],
  handlingFeeDiscountRecords: HandlingFeeDiscount[],
  daysToShow: number,
): { month: string; fee: number }[] {
  const now = new Date();
  const cutoffDate = new Date();
  if (daysToShow !== Infinity) {
    cutoffDate.setDate(now.getDate() - daysToShow);
    cutoffDate.setDate(1);
  } else {
    cutoffDate.setFullYear(2000, 0, 1);
  }

  const monthlyMap: { [month: string]: number } = {};

  tradeRecords.forEach((record) => {
    const recordDate = new Date(record.deal_time);
    if (recordDate >= cutoffDate) {
      const monthKey = `${recordDate.getFullYear()}-${String(recordDate.getMonth() + 1).padStart(2, "0")}`;
      monthlyMap[monthKey] = (monthlyMap[monthKey] || 0) + record.handling_fee;
    }
  });

  handlingFeeDiscountRecords.forEach((discount) => {
    const discountDate = new Date(discount.date);
    if (discountDate >= cutoffDate) {
      const monthKey = `${discountDate.getFullYear()}-${String(discountDate.getMonth() + 1).padStart(2, "0")}`;
      monthlyMap[monthKey] = (monthlyMap[monthKey] || 0) - discount.amount;
    }
  });

  const result = Object.entries(monthlyMap)
    .map(([month, fee]) => ({
      month: `${month.split("-")[0]}/${month.split("-")[1]}`,
      fee,
    }))
    .sort((a, b) => {
      const [yearA, monthA] = a.month.split("/").map(Number);
      const [yearB, monthB] = b.month.split("/").map(Number);
      if (yearA !== yearB) return yearA - yearB;
      return monthA - monthB;
    });

  return result;
}
