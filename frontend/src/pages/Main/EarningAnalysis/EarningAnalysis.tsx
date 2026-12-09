import React, {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";

import {
  Button,
  CashDividendRecordEditor,
  PageHeader,
  SegmentedControl,
  Skeleton,
  SpeedDial,
  TradeRecordEditor,
} from "../../../components";
import { formatAxisTick, formatMoney } from "../../../components/moneyFormat";
import RippleLink from "../../../components/Ripple/RippleLink";
import * as Icons from "../../../icons";
import { useAppSelector } from "../../../redux/hooks";
import type { EarningKind } from "../../../types";
import Api from "../../../utils/api";
import Env from "../../../utils/env";
import { useIsNarrowLayout } from "../../../utils/mediaQuery";
import { navigateBack } from "../../../utils/router";
import { getTaiwanYear } from "../../../utils/tradingSession";
import { useSavedView, useViewSaving } from "../useListViewHistory";
import {
  type EarningSource,
  formatWaterfallTick,
  getChartYears,
  getSidAmounts,
  getSidsWithEarning,
  getStacks,
  getSummary,
  getWaterfallAxis,
  getWaterfallRows,
  getYearAxis,
  getYearBars,
  hasEarningRecords,
  hasRecordsOfKind,
  pickAmount,
  type WaterfallRow,
  type YearBar,
} from "./earningAmounts";
import styles from "./EarningAnalysis.module.scss";

const KIND_OPTIONS: { label: string; value: EarningKind }[] = [
  { label: "合計", value: "total" },
  { label: "資本利得", value: "gain" },
  { label: "現金股利", value: "cashDividend" },
];

const KIND_NAME: Record<EarningKind, string> = {
  total: "實現損益",
  gain: "資本利得",
  cashDividend: "現金股利",
};

const YEAR_EMPTY_NOTE: Record<EarningKind, string> = {
  total: "這一年沒有實現的收益。",
  gain: "這一年沒有賣出股票。",
  cashDividend: "這一年沒有收到現金股利。",
};

const ALL_YEARS_EMPTY_NOTE: Record<Exclude<EarningKind, "total">, string> = {
  gain: "還沒有賣出過股票。賣出後，每檔股票的資本利得會列在這裡。",
  cashDividend: "還沒有現金股利紀錄。新增後，每檔股票的現金股利會列在這裡。",
};

/** What the waterfall's place says when it has no row (PERF-R17). */
function getEmptyNote(
  source: EarningSource,
  year: string | null,
  kind: EarningKind,
): string {
  const zeroNote = `${year ? `${year} 年` : ""}每檔股票的${KIND_NAME[kind]}加起來都是 $0。`;
  if (year !== null) {
    return hasRecordsOfKind(source, year, kind) ? zeroNote : YEAR_EMPTY_NOTE[kind];
  }
  // Across every year, 合計 always has records: the page shows the waterfall only when
  // the user has a sell or a cash dividend.
  return kind === "total" || hasRecordsOfKind(source, null, kind)
    ? zeroNote
    : ALL_YEARS_EMPTY_NOTE[kind];
}

type CompanyNames = { [sid: string]: string | null };

function EarningAnalysis() {
  const tradeRecords = useAppSelector((state) => state.tradeRecord.tradeRecords);
  const sidGainMap = useAppSelector((state) => state.tradeRecord.sidGainMap);
  const sidYearlyGainMap = useAppSelector(
    (state) => state.tradeRecord.sidYearlyGainMap,
  );
  const cashDividendRecords = useAppSelector(
    (state) => state.cashDividend.cashDividendRecords,
  );
  // Main covers the page until the records load; this covers a later reload, and a
  // failed one shows what the store holds.
  const isLoading = useAppSelector(
    (state) =>
      (!state.tradeRecord.hasLoaded && state.tradeRecord.isWaiting) ||
      (!state.cashDividend.hasLoaded && state.cashDividend.isWaiting),
  );
  const location = useLocation();
  const navigate = useNavigate();
  const isNarrowLayout = useIsNarrowLayout();
  const savedView = useSavedView("earningAnalysis");
  const [kind, setKind] = useState<EarningKind>(savedView?.kind ?? "total");
  const [selectedYear, setSelectedYear] = useState<string | null>(
    savedView?.year ?? null,
  );
  useViewSaving("earningAnalysis", { kind, year: selectedYear });
  const [activeModalName, setActiveModalName] = useState<
    "createTradeRecord" | "createCashDividend" | null
  >(null);

  const source: EarningSource = useMemo(
    () => ({ sidGainMap, sidYearlyGainMap, tradeRecords, cashDividendRecords }),
    [sidGainMap, sidYearlyGainMap, tradeRecords, cashDividendRecords],
  );
  const companyNames = useCompanyNames(source, isLoading);
  const years = getChartYears(source, getTaiwanYear(new Date()));
  // A kept year that no longer has a column, such as after its records were deleted,
  // falls back to every year.
  const year =
    selectedYear !== null && years.includes(selectedYear) ? selectedYear : null;

  const returnToDashboard = (): void => {
    navigateBack({ location, navigate }, Env.frontendRootPath);
  };
  const openEditor = (name: "createTradeRecord" | "createCashDividend"): void => {
    if (isNarrowLayout) {
      navigate(
        `${Env.frontendRootPath}records/${
          name === "createTradeRecord" ? "trade" : "cash-dividend"
        }/new`,
      );
      return;
    }
    setActiveModalName(name);
  };

  const renderContent = (): React.ReactNode => {
    if (isLoading) return <LoadingContent />;
    if (!hasEarningRecords(source)) {
      return (
        <div className={styles.empty}>
          <h2>還沒有實現的收益</h2>
          <p>
            賣出股票或收到現金股利後，這裡會畫出每年的實現損益，以及每檔股票讓實現損益增加或減少了多少。
          </p>
          <div className={styles.empty_actions}>
            <Button
              variant="primary_fill"
              onClick={() => openEditor("createTradeRecord")}
            >
              新增交易紀錄
            </Button>
            <Button variant="light" onClick={() => openEditor("createCashDividend")}>
              新增現金股利
            </Button>
          </div>
        </div>
      );
    }

    const summary = getSummary(source, year);
    const rows = getWaterfallRows(getSidAmounts(source, year), kind);
    const total = Math.round(pickAmount(summary, kind));
    const hasYearChart = years.length > 0;
    const emptyNote = getEmptyNote(source, year, kind);
    const waterfall = (
      <Waterfall
        title={hasYearChart ? `${year ? `${year} 年` : ""}各股票` : null}
        kind={kind}
        rows={rows}
        total={total}
        companyNames={companyNames.names}
        emptyNote={emptyNote}
      />
    );

    return (
      <>
        <div className={styles.top}>
          <Summary
            label={year ? `${year} 年實現損益` : "實現損益"}
            gain={Math.round(summary.gain)}
            cashDividend={Math.round(summary.cashDividend)}
            total={Math.round(summary.gain + summary.cashDividend)}
          />
          <SegmentedControl
            label="收益種類"
            optionWidth="84px"
            options={KIND_OPTIONS}
            value={kind}
            onChange={(value) => setKind(value as EarningKind)}
          />
        </div>
        {hasYearChart ? (
          <>
            <YearChart
              bars={getYearBars(source, years, kind)}
              kind={kind}
              selectedYear={year}
              isNarrowLayout={isNarrowLayout}
              onSelect={(clicked) => setSelectedYear(clicked === year ? null : clicked)}
              onClear={() => setSelectedYear(null)}
            />
            <div className={styles.stocks}>{waterfall}</div>
          </>
        ) : (
          waterfall
        )}
      </>
    );
  };

  return (
    <>
      <PageHeader
        className={styles.page_header}
        title="收益分析"
        backHint="回儀表板"
        onBack={returnToDashboard}
      />
      <div className={styles.main}>
        <SpeedDial />
        {companyNames.failed && (
          <p className={styles.notice}>
            <Icons.IconInfoCircle sideLength="14" />
            暫時取不到公司名稱，先以股票代號顯示。
          </p>
        )}
        <section className={styles.card} aria-label="收益分析" aria-busy={isLoading}>
          <div className={styles.card_scroller} data-page-scroll>
            <div className={styles.card_content}>{renderContent()}</div>
          </div>
        </section>
        {activeModalName === "createTradeRecord" && (
          <TradeRecordEditor hideModal={() => setActiveModalName(null)} />
        )}
        {activeModalName === "createCashDividend" && (
          <CashDividendRecordEditor hideModal={() => setActiveModalName(null)} />
        )}
      </div>
    </>
  );
}

export default memo(EarningAnalysis);

/** Names every stock that has an amount in any year (PERF-R16), not only overall. */
function useCompanyNames(
  source: EarningSource,
  isLoading: boolean,
): { names: CompanyNames; failed: boolean } {
  const [names, setNames] = useState<CompanyNames>({});
  const [failed, setFailed] = useState(false);
  // Waits for both kinds of records, so a load asks for the names once.
  const sidsKey = isLoading ? "" : getSidsWithEarning(source).join(",");

  useEffect(() => {
    if (!sidsKey) return;
    let isCurrent = true;
    const fetchCompanyNames = async (): Promise<void> => {
      try {
        const response = await Api.sendRequest(
          `market/company-names?sids=${sidsKey}`,
          "get",
        );
        if (!isCurrent) return;
        setNames((previous) => ({ ...previous, ...response }));
        setFailed(false);
      } catch {
        // Without the names, each row shows its sid.
        if (isCurrent) setFailed(true);
      }
    };
    void fetchCompanyNames();
    return () => {
      isCurrent = false;
    };
  }, [sidsKey]);

  return { names, failed };
}

const signClass = (value: number): string =>
  value > 0 ? styles.up : value < 0 ? styles.down : styles.flat;

function Summary({
  label,
  total,
  gain,
  cashDividend,
}: {
  label: string;
  total: number;
  gain: number;
  cashDividend: number;
}) {
  return (
    <div className={styles.summary}>
      <p className={styles.summary_label}>{label}</p>
      <p className={`${styles.summary_total} ${signClass(total)}`}>
        {formatMoney(total, { signed: true })}
      </p>
      <dl className={styles.summary_parts}>
        <div>
          <dt>資本利得</dt>
          <dd className={signClass(gain)}>{formatMoney(gain, { signed: true })}</dd>
        </div>
        <div>
          <dt>現金股利</dt>
          <dd className={signClass(cashDividend)}>
            {formatMoney(cashDividend, { signed: true })}
          </dd>
        </div>
      </dl>
    </div>
  );
}

function Legend({
  kind,
  variant,
}: {
  kind: EarningKind;
  variant: "year" | "waterfall";
}) {
  const items: { className: string; label: string }[] =
    kind === "cashDividend"
      ? [{ className: styles.swatch_dividend, label: "現金股利" }]
      : variant === "waterfall"
        ? [
            { className: styles.swatch_up, label: "讓實現損益增加" },
            { className: styles.swatch_down, label: "讓實現損益減少" },
          ]
        : [
            { className: styles.swatch_up, label: "獲利" },
            { className: styles.swatch_down, label: "虧損" },
            ...(kind === "total"
              ? [{ className: styles.swatch_dividend, label: "現金股利" }]
              : []),
          ];
  return (
    <div className={styles.legend} aria-hidden="true">
      {items.map((item) => (
        <span key={item.label}>
          <i className={item.className} />
          {item.label}
        </span>
      ))}
    </div>
  );
}

function YearChart({
  bars,
  kind,
  selectedYear,
  isNarrowLayout,
  onSelect,
  onClear,
}: {
  bars: YearBar[];
  kind: EarningKind;
  selectedYear: string | null;
  isNarrowLayout: boolean;
  onSelect: (year: string) => void;
  onClear: () => void;
}) {
  const columnsRef = useRef<HTMLDivElement>(null);
  const { top, bottom, ticks } = getYearAxis(bars);
  const span = top - bottom || 1;
  // Distance from the plot's top edge, in percent of its height.
  const at = (value: number): number => ((top - value) / span) * 100;
  const yearsKey = bars.map((bar) => bar.year).join(",");

  // Shows this year, or the kept year when the page comes back to it, once the columns
  // first appear; from then on the scroll position is the user's, so picking a year or
  // a kind, or a change in the years, leaves it alone.
  const initialYearRef = useRef(selectedYear);
  const hasPositionedRef = useRef(false);
  useLayoutEffect(() => {
    const columns = columnsRef.current;
    if (!columns || !yearsKey || hasPositionedRef.current) return;
    hasPositionedRef.current = true;
    const picked =
      initialYearRef.current &&
      columns.querySelector<HTMLElement>(`[data-year="${initialYearRef.current}"]`);
    if (picked) {
      columns.scrollLeft =
        picked.offsetLeft -
        columns.offsetLeft -
        (columns.clientWidth - picked.offsetWidth) / 2;
    } else {
      columns.scrollLeft = columns.scrollWidth;
    }
  }, [yearsKey]);

  const grid = ticks.map((tick) => (
    <span
      key={tick}
      className={`${styles.year_chart_grid} ${tick === 0 ? styles.zero : ""}`}
      style={{ top: `${at(tick)}%` }}
    />
  ));

  return (
    <section className={styles.year_chart} aria-labelledby="earning-analysis-years">
      <div className={styles.year_chart_head}>
        <h2 id="earning-analysis-years">各年度</h2>
        <Legend kind={kind} variant="year" />
        {selectedYear && (
          <Button
            variant="primary"
            className={styles.year_chart_reset}
            onClick={onClear}
          >
            看全部年度
          </Button>
        )}
      </div>
      <div className={styles.year_chart_body}>
        <div
          ref={columnsRef}
          className={`${styles.year_chart_cols} ${selectedYear ? styles.picked : ""}`}
          role="group"
          aria-label="選一年，只看那一年的股票"
        >
          {bars.map((bar) => {
            const parts =
              kind === "total"
                ? `，資本利得 ${formatMoney(Math.round(bar.gain), { signed: true })}，現金股利 ${formatMoney(Math.round(bar.cashDividend), { signed: true })}`
                : "";
            return (
              <button
                key={bar.year}
                type="button"
                className={styles.year_chart_col}
                data-year={bar.year}
                aria-pressed={bar.year === selectedYear}
                aria-label={`${bar.year} 年 ${formatMoney(bar.amount, { signed: true })}${parts}`}
                onClick={() => onSelect(bar.year)}
              >
                <span className={styles.year_chart_plot} aria-hidden="true">
                  {grid}
                  <YearBars bar={bar} at={at} />
                </span>
                <span className={styles.year_chart_year} aria-hidden="true">
                  {bar.year}
                </span>
                <span
                  className={`${styles.amount} ${signClass(bar.amount)}`}
                  aria-hidden="true"
                >
                  {formatMoney(bar.amount, { signed: true, compact: isNarrowLayout })}
                </span>
              </button>
            );
          })}
        </div>
        <div className={styles.year_chart_axis} aria-hidden="true">
          <span className={styles.year_chart_ticks}>
            {ticks.slice(1).map((tick) => (
              <span key={tick} style={{ top: `${at(tick)}%` }}>
                {formatAxisTick(tick)}
              </span>
            ))}
          </span>
        </div>
      </div>
    </section>
  );
}

/**
 * Capital gain sits on the zero line, above or below it, and dividends stack on the
 * same side; only a column's outer ends are rounded, so a stack reads as one bar.
 */
function YearBars({ bar, at }: { bar: YearBar; at: (value: number) => number }) {
  const segments: { key: string; className: string; from: number; to: number }[] = [];
  let up = 0;
  let down = 0;
  for (const [key, value, className] of [
    ["gain", bar.gain, bar.gain > 0 ? styles.swatch_up : styles.swatch_down],
    ["dividend", bar.cashDividend, styles.swatch_dividend],
  ] as const) {
    if (value > 0) {
      segments.push({ key, className, from: up, to: up + value });
      up += value;
    } else if (value < 0) {
      segments.push({ key, className, from: down, to: down + value });
      down += value;
    }
  }
  const { up: topEnd, down: bottomEnd } = getStacks(bar);
  return (
    <>
      {segments.map((segment) => {
        const high = Math.max(segment.from, segment.to);
        const low = Math.min(segment.from, segment.to);
        const capsTop = high > 0 && high === topEnd;
        const capsBottom = low < 0 && -low === bottomEnd;
        return (
          <span
            key={segment.key}
            className={`${styles.year_chart_bar} ${segment.className} ${
              capsTop ? styles.cap_up : ""
            } ${capsBottom ? styles.cap_down : ""} ${
              segment.from > 0
                ? styles.stacked_up
                : segment.from < 0
                  ? styles.stacked_down
                  : ""
            }`}
            style={{ top: `${at(high)}%`, height: `${at(low) - at(high)}%` }}
          />
        );
      })}
    </>
  );
}

function Waterfall({
  title,
  kind,
  rows,
  total,
  companyNames,
  emptyNote,
}: {
  title: string | null;
  kind: EarningKind;
  rows: WaterfallRow[];
  total: number;
  companyNames: CompanyNames;
  emptyNote: string;
}) {
  const heading = title && <h2>{title}</h2>;
  if (rows.length === 0) {
    return (
      <>
        {heading && <div className={styles.toolbar}>{heading}</div>}
        <p className={styles.inline_empty}>{emptyNote}</p>
      </>
    );
  }

  let running = 0;
  const steps = rows.map((row) => {
    const start = running;
    running += row.amount;
    return { ...row, start, end: running };
  });
  const { min, max, ticks } = getWaterfallAxis([
    ...steps.map((step) => step.end),
    total,
  ]);
  const x = (value: number): number => ((value - min) / (max - min || 1)) * 100;
  const shownTicks = ticks.filter(
    (_, index) => ticks.length <= 6 || index % 2 === 0 || index === ticks.length - 1,
  );
  const grid = ticks.map((tick) => (
    <span
      key={tick}
      className={`${styles.waterfall_grid} ${tick === 0 ? styles.zero : ""}`}
      style={{ left: `${x(tick)}%` }}
    />
  ));
  const barClass = (amount: number): string =>
    kind === "cashDividend"
      ? styles.swatch_dividend
      : amount < 0
        ? styles.swatch_down
        : styles.swatch_up;

  return (
    <div className={styles.waterfall}>
      <div className={styles.toolbar}>
        {heading}
        <Legend kind={kind} variant="waterfall" />
      </div>
      <div className={styles.waterfall_axis} aria-hidden="true">
        <span />
        <span className={styles.waterfall_track}>
          {shownTicks.map((tick) => (
            <span key={tick} style={{ left: `${x(tick)}%` }}>
              {formatWaterfallTick(tick)}
            </span>
          ))}
        </span>
        <span />
      </div>
      <ol>
        {steps.map((step) => {
          const name = companyNames[step.sid];
          return (
            <li key={step.sid}>
              <RippleLink
                className={styles.waterfall_link}
                to={`${Env.frontendRootPath}market/${step.sid}`}
              >
                <span className={styles.waterfall_label}>
                  <span className={styles.name}>{name ?? step.sid}</span>
                  {name && <span className={styles.sid}>{step.sid}</span>}
                </span>
                <span className={styles.waterfall_track} aria-hidden="true">
                  {grid}
                  <span
                    className={`${styles.waterfall_bar} ${barClass(step.amount)}`}
                    style={{
                      left: `${x(Math.min(step.start, step.end))}%`,
                      width: `${Math.abs(x(step.end) - x(step.start))}%`,
                    }}
                  />
                  <span
                    className={styles.waterfall_step}
                    style={{ left: `${x(step.end)}%` }}
                  />
                </span>
                <span className={`${styles.amount} ${signClass(step.amount)}`}>
                  {formatMoney(step.amount, { signed: true })}
                </span>
              </RippleLink>
            </li>
          );
        })}
        <li>
          <div className={`${styles.waterfall_link} ${styles.total}`}>
            <span className={styles.waterfall_label}>
              <span className={styles.name}>{KIND_NAME[kind]}</span>
            </span>
            <span className={styles.waterfall_track} aria-hidden="true">
              {grid}
              <span
                className={`${styles.waterfall_bar} ${styles.bar_total}`}
                style={{
                  left: `${x(Math.min(0, total))}%`,
                  width: `${Math.abs(x(total) - x(0))}%`,
                }}
              />
            </span>
            <span className={`${styles.amount} ${signClass(total)}`}>
              {formatMoney(total, { signed: true })}
            </span>
          </div>
        </li>
      </ol>
    </div>
  );
}

function LoadingContent() {
  const lineWidths = ["46%", "38%", "52%", "34%", "44%", "40%"];
  return (
    <>
      <div className={styles.top}>
        <div className={styles.summary}>
          <Skeleton width="72px" height="14px" />
          <Skeleton width="180px" height="36px" />
          <Skeleton width="220px" height="14px" />
        </div>
      </div>
      <div className={styles.year_chart}>
        <div className={styles.year_chart_head}>
          <Skeleton width="48px" height="14px" />
        </div>
        <div className={styles.year_chart_cols}>
          {[38, 52, 86, 70, 46].map((height, index) => (
            <div key={index} className={styles.year_chart_skeleton}>
              <span className={styles.year_chart_plot}>
                <Skeleton className={styles.year_chart_grid} style={{ top: "80%" }} />
                <Skeleton
                  className={styles.year_chart_bar}
                  style={{ bottom: "20%", height: `${height * 0.8}%` }}
                />
              </span>
              <Skeleton width="36px" height="14px" />
            </div>
          ))}
        </div>
      </div>
      <div className={styles.stocks}>
        {lineWidths.map((width, index) => (
          <div key={index} className={styles.skeleton_line}>
            <Skeleton width={width} height="16px" />
            <Skeleton width="72px" height="16px" />
          </div>
        ))}
      </div>
    </>
  );
}
