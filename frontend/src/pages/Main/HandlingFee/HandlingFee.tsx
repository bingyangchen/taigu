import React, { memo, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { useAddOrSearchOpener } from "../../../components/AddOrSearchModal/AddOrSearchModal";
import Button from "../../../components/Button/Button";
import Chart from "../../../components/Chart/Chart";
import type { ChartOption } from "../../../components/Chart/echarts";
import ClauseText from "../../../components/ClauseText/ClauseText";
import DollarSign from "../../../components/DollarSign/DollarSign";
import EmptyState, { LoadFailedState } from "../../../components/EmptyState/EmptyState";
import HandlingFeeDiscountEditor from "../../../components/HandlingFeeDiscountEditor/HandlingFeeDiscountEditor";
import InfiniteScrollSentinel from "../../../components/InfiniteScrollSentinel/InfiniteScrollSentinel";
import ListRow from "../../../components/ListRow/ListRow";
import { formatMoney } from "../../../components/moneyFormat";
import PageHeader from "../../../components/PageHeader/PageHeader";
import SegmentedControl from "../../../components/SegmentedControl/SegmentedControl";
import SpeedDial from "../../../components/SpeedDial/SpeedDial";
import { useAppSelector } from "../../../redux/hooks";
import {
  type AccountDataKind,
  useLoadStatus,
} from "../../../redux/slices/LoadStatusSlice";
import { selectNetHandlingFee } from "../../../redux/slices/TradeRecordSlice";
import { COLORS, FONT_SIZES } from "../../../styles/tokens";
import type { HandlingFeeDiscount, TradeRecord } from "../../../types";
import { roundAmount } from "../../../utils/amount";
import { addDays, getTodayDateString } from "../../../utils/date";
import Env from "../../../utils/env";
import { getDiscountTitle } from "../../../utils/handlingFeeDiscount";
import { useIsNarrowLayout } from "../../../utils/mediaQuery";
import { navigateBack } from "../../../utils/router";
import { useListViewSaving, useSavedListView } from "../useListViewHistory";
import styles from "./HandlingFee.module.scss";

const TIME_SPAN_OPTIONS_IN_DAYS = [182, 365, 1825, Infinity];

const MONTH_LENGTH = "YYYY-MM".length;

const USED_DATA_KINDS: AccountDataKind[] = ["tradeRecords", "handlingFeeDiscounts"];

function HandlingFee() {
  const netHandlingFee = useAppSelector(selectNetHandlingFee);
  const tradeRecords = useAppSelector((state) => state.tradeRecord.tradeRecords);
  const handlingFeeDiscountRecords = useAppSelector(
    (state) => state.handlingFeeDiscount.handlingFeeDiscountRecords,
  );
  const location = useLocation();
  const navigate = useNavigate();
  const isNarrowLayout = useIsNarrowLayout();
  const loadStatus = useLoadStatus(USED_DATA_KINDS);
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
  ): ((_hideModal: () => void) => React.ReactNode) => {
    const EditModalComponent = (hideModal: () => void) => {
      return <HandlingFeeDiscountEditor record={discount} hideModal={hideModal} />;
    };
    EditModalComponent.displayName = "EditModalComponent";
    return EditModalComponent;
  };

  const hasTradeRecords = tradeRecords.length > 0;
  const renderContent = (): React.ReactNode => {
    if (loadStatus.failure) {
      return <LoadFailedState failure={loadStatus.failure} />;
    }

    // Main's loading screen covers the page until its data first loads.
    if (loadStatus.status === "loading") return null;
    return (
      <div className={styles.container}>
        <div
          className={`${styles.left_block} ${hasTradeRecords ? "" : styles.fit_content}`}
        >
          <div className={styles.handling_fee_section}>
            <div className={styles.title}>累積費用與稅</div>
            <div className={styles.total_handling_fee}>
              {formatMoney(roundAmount(animatedHandlingFee))}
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
): ChartOption {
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
    grid: {
      left: "3%",
      right: "4%",
      bottom: "3%",
      top: "10%",
      outerBoundsMode: "same",
      outerBoundsContain: "axisLabel",
    },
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

/** Each month's net handling fee within the time span (FEE-R3), oldest first. */
function getMonthlyHandlingFeeData(
  tradeRecords: TradeRecord[],
  handlingFeeDiscountRecords: HandlingFeeDiscount[],
  daysToShow: number,
): { month: string; fee: number }[] {
  // Months as YYYY-MM, which sort and compare as text.
  const firstMonth =
    daysToShow === Infinity
      ? null
      : addDays(getTodayDateString(), -daysToShow).slice(0, MONTH_LENGTH);
  const monthToFee = new Map<string, number>();
  const addFee = (date: string, fee: number): void => {
    const month = date.slice(0, MONTH_LENGTH);
    if (firstMonth !== null && month < firstMonth) return;
    monthToFee.set(month, (monthToFee.get(month) ?? 0) + fee);
  };
  tradeRecords.forEach((record) => addFee(record.deal_time, record.handling_fee));
  handlingFeeDiscountRecords.forEach((discount) =>
    addFee(discount.date, -discount.amount),
  );

  return [...monthToFee]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([month, fee]) => ({ month: month.replace("-", "/"), fee }));
}
