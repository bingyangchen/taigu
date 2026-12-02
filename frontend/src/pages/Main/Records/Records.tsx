import React, {
  memo,
  MouseEventHandler,
  useId,
  useLayoutEffect,
  useState,
} from "react";
import { useSearchParams } from "react-router-dom";

import {
  CashDividendRecordEditor,
  CheckDeleteModal,
  DeletePreview,
  DollarSign,
  InfiniteScrollSentinel,
  ListRow,
  ScrollAwareFloatingControls,
  SearchKeywordInput,
  SpeedDial,
  TradeRecordEditor,
} from "../../../components";
import { useAppDispatch, useAppSelector } from "../../../redux/hooks";
import { deleteRecord as deleteCashDividendRecord } from "../../../redux/slices/CashDividendRecordSlice";
import { updateHeaderTitle } from "../../../redux/slices/MainPageSlice";
import { deleteRecord as deleteTradeRecord } from "../../../redux/slices/TradeRecordSlice";
import type { CashDividendRecord, TradeRecord } from "../../../types";
import { getWeekdayName } from "../../../utils/date";
import Env from "../../../utils/env";
import {
  formatNumber,
  getTradeSide,
  tradeSideToLabel,
} from "../../../utils/recordEditor";
import Util from "../../../utils/util";
import { useListViewSaving, useSavedListView } from "../useListViewHistory";
import { calculateDaySubtotal, type DaySubtotal } from "./daySubtotal";
import styles from "./Records.module.scss";

function Records() {
  const tradeRecords = useAppSelector((state) => state.tradeRecord.tradeRecords);
  const isWaitingTradeRecord = useAppSelector((state) => state.tradeRecord.isWaiting);
  const cashDividendRecords = useAppSelector(
    (state) => state.cashDividend.cashDividendRecords,
  );
  const isWaitingCashDividend = useAppSelector((state) => state.cashDividend.isWaiting);
  const dispatch = useAppDispatch();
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

  useLayoutEffect(() => {
    dispatch(updateHeaderTitle(null));
    return () => {
      dispatch(updateHeaderTitle(null));
    };
  }, [dispatch]);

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
    .sort((a, b) => Date.parse(b.deal_time) - Date.parse(a.deal_time))
    .filter(matchesSearchKeyword);
  const dateToRecords = makeDateToRecords(filteredRecords);
  const shownDateToRecords = makeDateToRecords(filteredRecords.slice(0, numberToShow));

  const handleLoadMore = (): void => setNumberToShow((count) => count * 2);

  const makeDeleteHandler =
    (record: TradeRecord | CashDividendRecord): (() => Promise<void>) =>
    async (): Promise<void> => {
      if (Util.isTradeRecord(record)) {
        await dispatch(deleteTradeRecord(record.id)).unwrap();
      } else {
        await dispatch(deleteCashDividendRecord(record.id)).unwrap();
      }
    };

  const makeEditModal = (
    record: TradeRecord | CashDividendRecord,
  ): ((_hideModal: MouseEventHandler) => React.ReactNode) => {
    const EditModalComponent = (hideModal: MouseEventHandler) => {
      return Util.isTradeRecord(record) ? (
        <TradeRecordEditor record={record} hideModal={hideModal} />
      ) : (
        <CashDividendRecordEditor record={record} hideModal={hideModal} />
      );
    };
    EditModalComponent.displayName = "EditModalComponent";
    return EditModalComponent;
  };

  const makeDeleteModal = (
    record: TradeRecord | CashDividendRecord,
  ): ((_hideModal: MouseEventHandler) => React.ReactNode) => {
    const DeleteModalComponent = (hideModal: MouseEventHandler) => {
      return (
        <CheckDeleteModal
          hideModal={hideModal}
          title={Util.isTradeRecord(record) ? "刪除交易紀錄？" : "刪除現金股利？"}
          description={
            Util.isTradeRecord(record)
              ? "刪除後，這筆紀錄會從投資績效、持股，以及費用與稅的統計中移除。"
              : "刪除後，這筆現金股利不會再計入收益分析。"
          }
          submitLabel={Util.isTradeRecord(record) ? "刪除交易紀錄" : "刪除現金股利"}
          isWaiting={
            Util.isTradeRecord(record) ? isWaitingTradeRecord : isWaitingCashDividend
          }
          onDelete={makeDeleteHandler(record)}
        >
          <DeletePreview
            title={`${record.sid} ${record.company_name}`}
            meta={record.deal_time}
            details={
              Util.isTradeRecord(record)
                ? [
                    {
                      label: "成交單價",
                      value: (
                        <>
                          <DollarSign />
                          {record.deal_price.toLocaleString()}
                        </>
                      ),
                    },
                    {
                      label: "類型",
                      value: getRecordTypeLabel(record),
                      tone: getTradeSide(record),
                    },
                    {
                      label: "股數",
                      value: `${Math.abs(record.deal_quantity).toLocaleString()} 股`,
                    },
                  ]
                : [
                    {
                      label: "入帳金額",
                      value: (
                        <>
                          <DollarSign />
                          {record.cash_dividend.toLocaleString()}
                        </>
                      ),
                    },
                  ]
            }
          />
        </CheckDeleteModal>
      );
    };
    DeleteModalComponent.displayName = "DeleteModalComponent";
    return DeleteModalComponent;
  };

  return (
    <div className={styles.main}>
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
                        target={record}
                        editModal={makeEditModal(record)}
                        deleteModal={makeDeleteModal(record)}
                        editPath={getEditPath(record)}
                      >
                        <div className={styles.record_row}>
                          <span className={styles.company}>
                            <span className={styles.sid}>{record.sid}</span>
                            <span className={styles.company_name}>
                              {record.company_name}
                            </span>
                          </span>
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
