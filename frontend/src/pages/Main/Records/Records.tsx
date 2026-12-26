import React, { memo, useId, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { useAddOrSearchOpener } from "../../../components/AddOrSearchModal/AddOrSearchModal";
import CashDividendRecordEditor from "../../../components/CashDividendRecordEditor/CashDividendRecordEditor";
import DollarSign from "../../../components/DollarSign/DollarSign";
import EmptyState, { LoadFailedState } from "../../../components/EmptyState/EmptyState";
import InfiniteScrollSentinel from "../../../components/InfiniteScrollSentinel/InfiniteScrollSentinel";
import ListRow from "../../../components/ListRow/ListRow";
import ScrollAwareFloatingControls from "../../../components/ScrollAwareFloatingControls/ScrollAwareFloatingControls";
import SearchKeywordInput from "../../../components/SearchKeywordInput/SearchKeywordInput";
import SpeedDial from "../../../components/SpeedDial/SpeedDial";
import TradeRecordEditor from "../../../components/TradeRecordEditor/TradeRecordEditor";
import * as Icons from "../../../icons";
import { useAppSelector } from "../../../redux/hooks";
import {
  type AccountDataKind,
  useLoadStatus,
} from "../../../redux/slices/LoadStatusSlice";
import type { CashDividendRecord, TradeRecord } from "../../../types";
import { getWeekdayName } from "../../../utils/date";
import Env from "../../../utils/env";
import { formatNumber } from "../../../utils/number";
import { getTradeSide, tradeSideToLabel } from "../../../utils/recordEditor";
import Util from "../../../utils/util";
import { useListViewSaving, useSavedListView } from "../useListViewHistory";
import { calculateDaySubtotal, type DaySubtotal } from "./daySubtotal";
import styles from "./Records.module.scss";

const USED_DATA_KINDS: AccountDataKind[] = ["tradeRecords", "cashDividendRecords"];

function Records() {
  const tradeRecords = useAppSelector((state) => state.tradeRecord.tradeRecords);
  const cashDividendRecords = useAppSelector(
    (state) => state.cashDividend.cashDividendRecords,
  );
  const loadStatus = useLoadStatus(USED_DATA_KINDS);
  const { openAddOrSearch, addOrSearchModal } = useAddOrSearchOpener();
  const dayHeadingIdPrefix = useId();
  const [searchParams] = useSearchParams();
  const savedListView = useSavedListView();
  const [searchKeyword, setSearchKeyword] = useState<string | null>(
    savedListView?.searchKeyword === undefined
      ? searchParams.get("sid")
      : savedListView.searchKeyword,
  );
  const [numberToShow, setNumberToShow] = useState(savedListView?.numberToShow ?? 15);
  useListViewSaving({ searchKeyword, numberToShow });

  const getRecordTypeLabel = (record: TradeRecord | CashDividendRecord): string => {
    if (!Util.isTradeRecord(record)) return "股利";
    return tradeSideToLabel[getTradeSide(record)];
  };
  const matchesSearchKeyword = (record: TradeRecord | CashDividendRecord): boolean =>
    !searchKeyword ||
    record.sid.includes(searchKeyword) ||
    record.company_name.includes(searchKeyword) ||
    record.deal_time.includes(searchKeyword) ||
    getRecordTypeLabel(record).includes(searchKeyword);
  const filteredRecords = [...tradeRecords, ...cashDividendRecords]
    // Dates are YYYY-MM-DD, so their text sorts by date.
    .sort((a, b) => b.deal_time.localeCompare(a.deal_time))
    .filter(matchesSearchKeyword);
  const dateToRecords = makeDateToRecords(filteredRecords);
  const shownDateToRecords = makeDateToRecords(filteredRecords.slice(0, numberToShow));

  const handleLoadMore = (): void => setNumberToShow((count) => count * 2);

  const makeEditModal = (
    record: TradeRecord | CashDividendRecord,
  ): ((_hideModal: () => void) => React.ReactNode) => {
    const EditModalComponent = (hideModal: () => void) => {
      return Util.isTradeRecord(record) ? (
        <TradeRecordEditor record={record} hideModal={hideModal} />
      ) : (
        <CashDividendRecordEditor record={record} hideModal={hideModal} />
      );
    };
    EditModalComponent.displayName = "EditModalComponent";
    return EditModalComponent;
  };

  const renderContent = (): React.ReactNode => {
    if (loadStatus.failure) {
      return <LoadFailedState failure={loadStatus.failure} />;
    }

    // Main's loading screen covers the page until its data first loads.
    if (loadStatus.status === "loading") return null;
    if (tradeRecords.length === 0 && cashDividendRecords.length === 0) {
      return (
        <EmptyState
          icon={<Icons.IconClockHistory sideLength="32" />}
          title="還沒有任何紀錄"
          description="交易紀錄與現金股利會依日期排在這裡，持股、報酬與費用都由這些紀錄算出。"
          actions={[
            {
              label: "新增交易紀錄",
              onClick: () => openAddOrSearch("createTradeRecord"),
            },
            {
              label: "新增現金股利",
              onClick: () => openAddOrSearch("createCashDividendRecord"),
            },
          ]}
        />
      );
    }
    return (
      <>
        <ScrollAwareFloatingControls className={styles.search_controls}>
          <SearchKeywordInput
            placeholder="輸入證券代號或名稱"
            keyword={searchKeyword ?? ""}
            onChange={setSearchKeyword}
          />
        </ScrollAwareFloatingControls>
        {filteredRecords.length === 0 ? (
          <div className={styles.empty_section}>目前沒有紀錄</div>
        ) : (
          <div className={styles.record_list}>
            <div className={styles.list_scroller} data-page-scroll>
              {Array.from(shownDateToRecords, ([date, records]) => {
                const headingId = `${dayHeadingIdPrefix}-${date}`;
                return (
                  <div
                    key={date}
                    role="group"
                    className={styles.day_group}
                    aria-labelledby={headingId}
                  >
                    <div className={styles.day_header}>
                      <h2 id={headingId} className={styles.day_date}>
                        {date}（{getWeekdayName(date)}）
                      </h2>
                      {!searchKeyword && (
                        <DaySubtotalAmounts
                          subtotal={calculateDaySubtotal(dateToRecords.get(date) ?? [])}
                        />
                      )}
                    </div>
                    <div className={styles.day_records}>
                      {records.map((record) => (
                        <ListRow
                          key={`${
                            Util.isTradeRecord(record) ? "trade" : "cash-dividend"
                          }-${record.id}`}
                          editModal={makeEditModal(record)}
                          editPath={getEditPath(record)}
                        >
                          <div className={styles.record_row}>
                            <Link
                              className={styles.company}
                              to={`${Env.frontendRootPath}market/${record.sid}`}
                            >
                              <span className={styles.sid}>{record.sid}</span>
                              <span className={styles.company_name}>
                                {record.company_name}
                              </span>
                            </Link>
                            <span className={styles.record_metrics}>
                              <span
                                className={`${styles.record_type} ${
                                  Util.isTradeRecord(record)
                                    ? styles[getTradeSide(record)]
                                    : styles.dividend
                                }`}
                              >
                                {getRecordTypeLabel(record)}
                              </span>
                              {Util.isTradeRecord(record) && (
                                <span className={styles.quantity}>
                                  {Math.abs(record.deal_quantity).toLocaleString()} 股
                                </span>
                              )}
                              <span className={styles.price}>
                                {Util.isTradeRecord(record) && (
                                  <span className={styles.multiply}>×</span>
                                )}
                                <DollarSign />
                                {Util.isTradeRecord(record)
                                  ? record.deal_price.toLocaleString()
                                  : record.cash_dividend.toLocaleString()}
                              </span>
                            </span>
                          </div>
                        </ListRow>
                      ))}
                    </div>
                  </div>
                );
              })}
              <InfiniteScrollSentinel
                hasMore={filteredRecords.length > numberToShow}
                onLoadMore={handleLoadMore}
              />
            </div>
          </div>
        )}
      </>
    );
  };

  return (
    <div className={styles.main}>
      {renderContent()}
      {addOrSearchModal}
      <SpeedDial />
    </div>
  );
}

export default memo(Records);

function DaySubtotalAmounts({ subtotal }: { subtotal: DaySubtotal }) {
  const labelAndAmounts: [string, number][] = [];
  if (subtotal.trade) {
    const { netSellAmount, handlingFee } = subtotal.trade;
    labelAndAmounts.push(
      [netSellAmount > 0 ? "淨賣出" : "淨買進", Math.abs(netSellAmount)],
      ["費用與稅", handlingFee],
    );
  }
  if (subtotal.cashDividend !== null) {
    labelAndAmounts.push(["股利", subtotal.cashDividend]);
  }
  return (
    <span className={styles.day_subtotal}>
      {labelAndAmounts.map(([label, amount]) => (
        <span key={label} className={styles.day_amount}>
          <span className={styles.day_amount_label}>{label}</span>
          <span className={styles.day_amount_value}>
            <DollarSign />
            {formatNumber(amount)}
          </span>
        </span>
      ))}
    </span>
  );
}

function makeDateToRecords(
  records: (TradeRecord | CashDividendRecord)[],
): Map<string, (TradeRecord | CashDividendRecord)[]> {
  const dateToRecords = new Map<string, (TradeRecord | CashDividendRecord)[]>();
  for (const record of records) {
    const dayRecords = dateToRecords.get(record.deal_time);
    if (dayRecords) {
      dayRecords.push(record);
    } else {
      dateToRecords.set(record.deal_time, [record]);
    }
  }
  return dateToRecords;
}

function getEditPath(record: TradeRecord | CashDividendRecord): string {
  return Util.isTradeRecord(record)
    ? `${Env.frontendRootPath}records/trade/${record.id}/edit`
    : `${Env.frontendRootPath}records/cash-dividend/${record.id}/edit`;
}
